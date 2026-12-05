// Ready-made YouTube playlists, played inside Neevora's player.
// Quota-friendly: a playlist search costs 100 units, so every result is
// kept (24 hours for searches, 6 hours for a playlist's songs).
// Shared by the PC server and the cloud worker:
//   createPlaylists({ fetch, cache, key })  cache: { get, set } (may be async)
const API = 'https://www.googleapis.com/youtube/v3';
const HOUR = 60 * 60 * 1000;

export const PLAYLIST_CATEGORIES = [
  ['top', 'Top hits', 'latest top hits india songs playlist'],
  ['bollywood', 'Bollywood', 'bollywood hits songs playlist'],
  ['punjabi', 'Punjabi', 'punjabi hits songs playlist'],
  ['romantic', 'Romantic', 'romantic hindi songs playlist'],
  ['lofi', 'Lo-fi', 'hindi lofi chill songs playlist'],
  ['south', 'South Indian', 'tamil telugu hit songs playlist'],
  ['party', 'Party', 'party dance songs playlist'],
  ['workout', 'Workout', 'workout gym songs playlist'],
  ['english', 'English pop', 'english pop hits playlist'],
  ['devotional', 'Devotional', 'bhakti devotional songs playlist'],
].map(([id, name, query]) => ({ id, name, query }));

const bestThumb = (t = {}) => (t.maxres || t.standard || t.high || t.medium || t.default || {}).url || null;

function seconds(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  return m ? (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0) : 0;
}

// "Kesariya - Brahmastra | Ranbir Kapoor | Pritam (Official Video) 4K" -> "Kesariya - Brahmastra"
function cleanTitle(t) {
  return t
    .split(/\s[|｜]\s/)[0]
    .replace(/[([{][^)\]}]*(official|video|audio|lyric|4k|hd|full song|visualizer|music)[^)\]}]*[)\]}]/gi, '')
    .replace(/\b(official (music )?video|official audio|lyrical video|full video song|full song|video song)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s\-–:]+$/, '')
    .trim();
}
const cleanChannel = (c = '') => c.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();

// Whether a video will really play in Neevora's embedded player, here:
// embedding allowed, public, finished processing, not age-restricted (those
// never play outside YouTube) and not blocked in the listener's country.
// Removed videos and videos of closed channels aren't returned at all.
export function playableHere(v, region = 'IN') {
  if (!v) return false;
  const st = v.status || {};
  if (st.embeddable === false || st.privacyStatus === 'private') return false;
  if (st.uploadStatus && st.uploadStatus !== 'processed') return false;
  const cd = v.contentDetails || {};
  if (cd.contentRating?.ytRating === 'ytAgeRestricted') return false;
  const rr = cd.regionRestriction;
  if (rr?.blocked?.includes(region)) return false;
  if (rr?.allowed && !rr.allowed.includes(region)) return false;
  return true;
}

const words = (t) =>
  String(t || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length > 2 && !/^(official|video|audio|full|hindi|english|episode|part|new|the|and)$/.test(w));

export function createPlaylists({ fetch, cache, key, meter = null }) {
  const apiKey = () => String((typeof key === 'function' ? key() : key) || '').trim();
  const inflight = new Map();

  async function cachedFor(name, ttl, fn) {
    const hit = await cache.get(name);
    if (hit && Date.now() - hit.t < ttl) return hit.v;
    if (inflight.has(name)) return inflight.get(name);
    const job = fn()
      .then(async (v) => {
        await cache.set(name, { t: Date.now(), v });
        return v;
      })
      .finally(() => inflight.delete(name));
    inflight.set(name, job);
    return job;
  }

  async function call(endpoint, params) {
    const cost = endpoint === 'search' ? 100 : 1;
    if (meter && !(await meter.allow(cost))) throw Object.assign(new Error("YouTube's daily limit is used up. Playlists will be back tomorrow."), { status: 429 });
    const res = await fetch(`${API}/${endpoint}?${new URLSearchParams({ ...params, key: apiKey() })}`);
    await meter?.spend(cost);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = body.error?.errors?.[0]?.reason || '';
      const quota = /quota/i.test(reason);
      if (quota) await meter?.exhausted();
      throw Object.assign(new Error(quota ? "YouTube's daily limit is used up. Playlists will be back tomorrow." : 'YouTube playlists are unavailable right now'), {
        status: quota ? 429 : 502,
      });
    }
    return body;
  }

  async function findPlaylists(query) {
    const found = await call('search', { part: 'snippet', type: 'playlist', maxResults: '15', q: query, regionCode: 'IN' });
    const ids = found.items.map((i) => i.id.playlistId).filter(Boolean);
    if (!ids.length) return [];
    const details = await call('playlists', { part: 'snippet,contentDetails', id: ids.join(','), maxResults: '50' });
    return details.items
      .filter((p) => (p.contentDetails?.itemCount || 0) >= 8)
      .map((p) => ({
        id: p.id,
        title: p.snippet.title,
        channel: p.snippet.channelTitle,
        cover: bestThumb(p.snippet.thumbnails),
        count: p.contentDetails.itemCount,
      }));
  }

  function featuredPlaylists(category) {
    const cat = PLAYLIST_CATEGORIES.find((c) => c.id === category) || PLAYLIST_CATEGORIES[0];
    return cachedFor(`cat:${cat.id}`, 24 * HOUR, () => findPlaylists(cat.query));
  }

  function searchPlaylists(term) {
    return cachedFor(`q:${term.toLowerCase()}`, 24 * HOUR, () => findPlaylists(term + ' playlist'));
  }

  function playlistTracks(playlistId) {
    return cachedFor(`pl:${playlistId}`, 6 * HOUR, async () => {
      const info = await call('playlists', { part: 'snippet,contentDetails', id: playlistId });
      const p = info.items?.[0];
      if (!p) throw Object.assign(new Error("Couldn't find that playlist. On YouTube, set it to Public or Unlisted, then try again."), { status: 404 });

      // Up to 200 songs (4 pages of 50: 1 quota unit each).
      const items = [];
      let pageToken;
      for (let page = 0; page < 4; page++) {
        const r = await call('playlistItems', { part: 'snippet,contentDetails', playlistId, maxResults: '50', ...(pageToken ? { pageToken } : {}) });
        items.push(...r.items);
        pageToken = r.nextPageToken;
        if (!pageToken) break;
      }
      const ids = items.map((i) => i.contentDetails?.videoId).filter(Boolean);
      // Length, and whether the owner lets it play outside YouTube.
      const videos = new Map();
      for (let i = 0; i < ids.length; i += 50) {
        const r = await call('videos', { part: 'contentDetails,status,snippet', id: ids.slice(i, i + 50).join(','), maxResults: '50' });
        for (const v of r.items) videos.set(v.id, v);
      }
      const tracks = [];
      for (const item of items) {
        const vid = item.contentDetails?.videoId;
        const v = videos.get(vid);
        if (!playableHere(v)) continue;
        const channel = item.snippet.videoOwnerChannelTitle || v.snippet.channelTitle || '';
        tracks.push({
          id: 'yt:' + vid,
          videoId: vid,
          title: cleanTitle(v.snippet.title) || v.snippet.title,
          artist: cleanChannel(channel),
          artistId: null,
          album: p.snippet.title,
          albumId: null,
          artwork: bestThumb(v.snippet.thumbnails),
          duration: seconds(v.contentDetails?.duration) * 1000,
          preview: null,
        });
      }
      return {
        playlist: { id: p.id, title: p.snippet.title, channel: p.snippet.channelTitle, cover: bestThumb(p.snippet.thumbnails), description: (p.snippet.description || '').slice(0, 300) },
        tracks,
      };
    });
  }

  // Songs for a list of video ids (a YouTube Mix: its ids come from YouTube's own
  // player on the phone, since YouTube's data service doesn't list Mixes).
  // 1 quota unit per 50 videos; kept 6 hours.
  function videoTracks(ids, album = 'YouTube Mix') {
    const clean = [...new Set(ids.filter((v) => /^[A-Za-z0-9_-]{11}$/.test(v)))].slice(0, 50);
    if (!clean.length) return Promise.resolve({ tracks: [] });
    return cachedFor(`v:${clean.join(',')}`, 6 * HOUR, async () => {
      const r = await call('videos', { part: 'contentDetails,status,snippet', id: clean.join(','), maxResults: '50' });
      const byId = new Map(r.items.map((v) => [v.id, v]));
      const tracks = [];
      for (const vid of clean) {
        const v = byId.get(vid);
        if (!playableHere(v)) continue;
        tracks.push({
          id: 'yt:' + vid,
          videoId: vid,
          title: cleanTitle(v.snippet.title) || v.snippet.title,
          artist: cleanChannel(v.snippet.channelTitle || ''),
          artistId: null,
          album,
          albumId: null,
          artwork: bestThumb(v.snippet.thumbnails),
          duration: seconds(v.contentDetails?.duration) * 1000,
          preview: null,
        });
      }
      return { tracks };
    });
  }

  // Another upload of the same video, for one that stopped playing (removed,
  // its channel closed, or blocked here). Talks and speeches are often
  // uploaded by many channels. Same words in the title and about the same
  // length; the same channel first. 101 quota units, only when one fails;
  // the answer is kept 7 days.
  function replacementVideos({ videoId, title, artist = '', duration = 0 }) {
    const want = words(title);
    if (!want.length) return Promise.resolve({ videoIds: [] });
    return cachedFor(`alt:${videoId}`, 7 * 24 * HOUR, async () => {
      const found = await call('search', { part: 'snippet', type: 'video', maxResults: '10', q: `${title} ${artist}`.trim().slice(0, 120), videoEmbeddable: 'true', videoSyndicated: 'true', regionCode: 'IN' });
      const ids = found.items.map((i) => i.id.videoId).filter((v) => v && v !== videoId);
      if (!ids.length) return { videoIds: [] };
      const r = await call('videos', { part: 'contentDetails,status,snippet', id: ids.join(','), maxResults: '50' });
      const secs = Math.round((Number(duration) || 0) / 1000);
      const channel = cleanChannel(artist).toLowerCase();
      const ranked = r.items
        .filter((v) => playableHere(v))
        .map((v) => {
          const have = new Set(words(v.snippet.title));
          const share = want.filter((w) => have.has(w)).length / want.length;
          const len = seconds(v.contentDetails?.duration);
          const off = secs && len ? Math.abs(len - secs) : 0;
          const sameChannel = channel && cleanChannel(v.snippet.channelTitle).toLowerCase() === channel;
          return { id: v.id, share, ok: share >= 0.7 && (!secs || !len || off <= Math.max(60, secs * 0.1)), score: share * 10 - off / 60 + (sameChannel ? 5 : 0) };
        })
        .filter((x) => x.ok)
        .sort((a, b) => b.score - a.score);
      return { videoIds: ranked.slice(0, 3).map((x) => x.id) };
    });
  }

  return { featuredPlaylists, searchPlaylists, playlistTracks, videoTracks, replacementVideos };
}
