// Podcasts & talks from YouTube: horror stories, spiritual talks, motivation,
// stories, comedy, katha… played in YouTube's own player inside Neevora.
// Same rules as core/ytplaylists.js: searches cost 100 quota units, so every
// answer is kept (24 hours), and nothing is ever downloaded.
// Shared by the PC server and the cloud worker:
//   createTalks({ fetch, cache, key, meter })  cache: { get, set } (may be async)
import { createPlaylists } from './ytplaylists.js';

const API = 'https://www.googleapis.com/youtube/v3';
const HOUR = 60 * 60 * 1000;

// Shelves on the Podcasts page: ready-made YouTube playlists for each kind of talk.
export const TALK_CATEGORIES = [
  ['hindi', 'Hindi podcasts', 'hindi podcast full episodes'],
  ['horror', 'Horror stories', 'hindi horror stories'],
  ['spiritual', 'Spiritual talks', 'osho sadhguru spiritual talks hindi'],
  ['motivation', 'Motivation', 'motivational speech hindi'],
  ['stories', 'Stories & audiobooks', 'hindi audiobook kahaniyan'],
  ['katha', 'Katha & pravachan', 'katha pravachan bhagwat'],
  ['mythology', 'Mythology & history', 'mahabharata ramayana stories hindi'],
  ['comedy', 'Comedy', 'hindi stand up comedy'],
  ['kids', 'Kids stories', 'hindi kids moral stories'],
  ['crime', 'True crime', 'true crime stories hindi'],
  ['business', 'Business & tech', 'business startup tech podcast india'],
  ['english', 'English podcasts', 'english podcast full episodes'],
].map(([id, name, query]) => ({ id, name, query }));

const bestThumb = (t = {}) => (t.maxres || t.standard || t.high || t.medium || t.default || {}).url || null;
function seconds(iso) {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  return m ? (Number(m[1]) || 0) * 86400 + (Number(m[2]) || 0) * 3600 + (Number(m[3]) || 0) * 60 + (Number(m[4]) || 0) : 0;
}
const cleanChannel = (c = '') => c.replace(/\s*-\s*Topic$/i, '').trim();

// Can this video play here, for a listener in India?
function playable(v) {
  if (!v || v.status?.embeddable === false || v.status?.privacyStatus === 'private') return false;
  if (v.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted') return false;
  const r = v.contentDetails?.regionRestriction;
  if (r?.blocked?.includes('IN')) return false;
  if (r?.allowed && !r.allowed.includes('IN')) return false;
  if (v.snippet?.liveBroadcastContent && v.snippet.liveBroadcastContent !== 'none') return false;
  return seconds(v.contentDetails?.duration) > 0;
}

export function createTalks({ fetch, cache, key, meter = null }) {
  const apiKey = () => String((typeof key === 'function' ? key() : key) || '').trim();
  const lists = createPlaylists({ fetch, cache, key, meter });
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
    const used = "YouTube's daily limit is used up. Talks will be back tomorrow.";
    if (meter && !(await meter.allow(cost))) throw Object.assign(new Error(used), { status: 429 });
    const res = await fetch(`${API}/${endpoint}?${new URLSearchParams({ ...params, key: apiKey() })}`);
    await meter?.spend(cost);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const quota = /quota/i.test(body.error?.errors?.[0]?.reason || '');
      if (quota) await meter?.exhausted();
      throw Object.assign(new Error(quota ? used : 'YouTube talks are unavailable right now'), { status: quota ? 429 : 502 });
    }
    return body;
  }

  // One shelf: ready-made playlists for a kind of talk (kept 24 hours).
  function featuredTalks(category) {
    const cat = TALK_CATEGORIES.find((c) => c.id === category) || TALK_CATEGORIES[0];
    return lists.searchPlaylists(cat.query);
  }

  // Long videos (full episodes, talks, stories) for a search, as playable tracks.
  // length: 'long' (over 20 minutes) or 'medium' (4 to 20 minutes). Kept 24 hours.
  function searchEpisodes(term, length = 'long') {
    const q = String(term || '').trim().slice(0, 80);
    const len = length === 'medium' ? 'medium' : 'long';
    if (!q) return Promise.resolve({ episodes: [] });
    return cachedFor(`ep:${len}:${q.toLowerCase()}`, 24 * HOUR, async () => {
      const found = await call('search', {
        part: 'snippet',
        type: 'video',
        q,
        maxResults: '25',
        regionCode: 'IN',
        videoDuration: len,
        videoEmbeddable: 'true',
        videoSyndicated: 'true',
        safeSearch: 'moderate',
      });
      const ids = (found.items || []).map((i) => i.id?.videoId).filter(Boolean);
      if (!ids.length) return { episodes: [] };
      const r = await call('videos', { part: 'contentDetails,status,snippet', id: ids.join(','), maxResults: '50' });
      const byId = new Map((r.items || []).map((v) => [v.id, v]));
      const episodes = [];
      for (const vid of ids) {
        const v = byId.get(vid);
        if (!playable(v)) continue;
        episodes.push({
          id: 'yt:' + vid,
          videoId: vid,
          title: String(v.snippet.title || '').slice(0, 200),
          artist: cleanChannel(v.snippet.channelTitle || ''),
          artistId: null,
          album: 'Podcasts & talks',
          albumId: null,
          artwork: bestThumb(v.snippet.thumbnails),
          duration: seconds(v.contentDetails?.duration) * 1000,
          preview: null,
          published: v.snippet.publishedAt || null,
        });
      }
      return { episodes };
    });
  }

  return { featuredTalks, searchEpisodes };
}
