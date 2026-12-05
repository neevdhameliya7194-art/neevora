// YouTube channels as Community playlists (owner only).
// The owner adds a channel once; its uploads become a Community library whose
// songs play through YouTube's own player. A scheduled job (every 30 minutes)
// and each visit to the library check the channel for new uploads, cheaply:
// one quota unit to look at the newest upload, a full refresh only on change.
//
//   POST /community/youtube {idToken, channel}   add or refresh a channel (owner accounts only)

const API = 'https://www.googleapis.com/youtube/v3';
const MAX_VIDEOS = 500; // 10 pages of 50
const CHECK_EVERY = 10 * 60 * 1000; // a library visit re-checks at most every 10 minutes

const bestThumb = (t = {}) => (t.maxres || t.standard || t.high || t.medium || t.default || {}).url || null;
function seconds(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  return m ? (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0) : 0;
}

async function yt(env, endpoint, params, meter) {
  const cost = 1;
  if (meter && !(await meter.allow(cost))) throw Object.assign(new Error("YouTube's daily limit is used up. Please try again tomorrow."), { status: 429 });
  const res = await fetch(`${API}/${endpoint}?${new URLSearchParams({ ...params, key: env.YOUTUBE_API_KEY })}`);
  await meter?.spend(cost);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error('YouTube is unavailable right now'), { status: 502 });
  return body;
}

// "https://youtube.com/@Handle", "@Handle", ".../channel/UC...", or "UC..." -> the channel
export async function findChannel(env, input, meter) {
  const s = String(input || '').trim();
  const id = /(?:channel\/)?(UC[\w-]{22})/.exec(s)?.[1];
  const handle = id ? null : /@([\w.\-·]{3,100})/.exec(s)?.[1];
  if (!id && !handle) throw Object.assign(new Error('Paste a YouTube channel link, like youtube.com/@yourchannel'), { status: 400 });
  const r = await yt(env, 'channels', { part: 'snippet,contentDetails', ...(id ? { id } : { forHandle: '@' + handle }) }, meter);
  const c = r.items?.[0];
  if (!c) throw Object.assign(new Error("Couldn't find that YouTube channel"), { status: 404 });
  return {
    id: c.id,
    title: c.snippet.title,
    about: c.snippet.description || '',
    thumb: bestThumb(c.snippet.thumbnails),
    uploads: c.contentDetails.relatedPlaylists.uploads,
  };
}

// Refreshes one channel library. `force` skips the cheap "anything new?" check.
export async function syncChannel(env, ch, meter, force = false) {
  const first = await yt(env, 'playlistItems', { part: 'contentDetails', playlistId: ch.uploads, maxResults: '50' }, meter);
  const newest = first.items?.[0]?.contentDetails?.videoId || '';
  const total = first.pageInfo?.totalResults || 0;
  const now = Date.now();
  if (!force && newest === ch.latest && total === ch.total) {
    await env.DB.prepare('UPDATE cchannels SET synced = ? WHERE lib = ?').bind(now, ch.lib).run();
    return { changed: false };
  }

  // Every upload (newest first), then each video's length and whether it may play outside YouTube.
  const ids = [];
  let page = first;
  for (let n = 0; ; n++) {
    for (const i of page.items || []) if (i.contentDetails?.videoId) ids.push(i.contentDetails.videoId);
    if (!page.nextPageToken || ids.length >= MAX_VIDEOS || n >= 9) break;
    page = await yt(env, 'playlistItems', { part: 'contentDetails', playlistId: ch.uploads, maxResults: '50', pageToken: page.nextPageToken }, meter);
  }
  const videos = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await yt(env, 'videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(','), maxResults: '50' }, meter);
    const byId = new Map((r.items || []).map((v) => [v.id, v]));
    for (const vid of ids.slice(i, i + 50)) {
      const v = byId.get(vid);
      if (!v || v.status?.embeddable === false || v.status?.privacyStatus === 'private') continue;
      if (v.snippet?.liveBroadcastContent && v.snippet.liveBroadcastContent !== 'none') continue; // live or upcoming
      videos.push({
        video: vid,
        title: String(v.snippet.title || '').slice(0, 150),
        duration: seconds(v.contentDetails?.duration) * 1000,
        artwork: bestThumb(v.snippet.thumbnails),
        published: v.snippet.publishedAt || null,
      });
    }
  }

  const stamp = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM cvideos WHERE lib = ?').bind(ch.lib),
    ...videos.map((v, pos) =>
      env.DB.prepare('INSERT INTO cvideos (id, lib, video, title, duration, artwork, pos, published) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(ch.lib + ':' + v.video, ch.lib, v.video, v.title, v.duration, v.artwork, pos, v.published),
    ),
    env.DB.prepare('UPDATE cchannels SET synced = ?, latest = ?, total = ? WHERE lib = ?').bind(now, newest, total, ch.lib),
    env.DB.prepare('UPDATE clibs SET updated = ? WHERE id = ?').bind(stamp, ch.lib),
  ]);
  return { changed: true, count: videos.length };
}

// A visit to a channel library: re-check the channel if it's been a while.
export async function freshen(env, lib, meter) {
  const ch = await env.DB.prepare('SELECT * FROM cchannels WHERE lib = ?').bind(lib).first();
  if (!ch || Date.now() - ch.synced < CHECK_EVERY || !env.YOUTUBE_API_KEY) return;
  // Only one visit does the refresh: many at once can't each spend YouTube quota.
  const claim = await env.DB.prepare('UPDATE cchannels SET synced = ? WHERE lib = ? AND synced = ?').bind(Date.now(), lib, ch.synced).run();
  if (!claim.meta?.changes) return;
  try {
    await syncChannel(env, ch, meter);
  } catch (e) {
    console.log('[channels] refresh failed', e.message);
  }
}

// Every 30 minutes (wrangler.toml [triggers]): check each channel for new uploads.
export async function syncAll(env, meter) {
  if (!env.YOUTUBE_API_KEY) return;
  const { results } = await env.DB.prepare('SELECT * FROM cchannels').all();
  for (const ch of results) {
    try {
      await syncChannel(env, ch, meter);
    } catch (e) {
      console.log('[channels] sync failed', ch.lib, e.message);
    }
  }
}

export const ownerEmails = (env) =>
  String(env.OWNER_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
export const isOwnerAccount = (env, claims) => Boolean(claims?.email && claims.email_verified === true && ownerEmails(env).includes(String(claims.email).toLowerCase()));
