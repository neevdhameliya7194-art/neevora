// Artist photos and "fans also like" from Deezer's free public API (no key).
// Apple's catalog has no artist photos, so Neevora matches artists by name.
// Shared by the PC server, the Android app and the cloud worker:
//   createArtists({ fetch, cache })  cache: { get(key), set(key, value) } (may be async)
const API = 'https://api.deezer.com';
const DAY = 24 * 60 * 60 * 1000;

// Compare names loosely: "A.R. Rahman" = "AR Rahman", accents ignored.
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');

// Last resort for a photo: the artist's Wikipedia picture, used only when
// Wikipedia describes the page as a musician (so it's the right person).
const MUSICIAN = /singer|composer|musician|rapper|songwriter|lyricist|music producer|record producer|music director|band|duo|group|vocalist|dj\b|playback/i;

export function createArtists({ fetch, cache }) {
  const inflight = new Map();

  // Deezer allows about 50 requests per 5 seconds: keep at most 6 running at
  // once, and wait and retry if Deezer says to slow down.
  const MAX_RUNNING = 6;
  let running = 0;
  const waiting = [];
  async function slot() {
    if (running >= MAX_RUNNING) await new Promise((r) => waiting.push(r));
    running++;
  }
  function release() {
    running--;
    waiting.shift()?.();
  }

  async function deezer(pathAndQuery, attempt = 1) {
    await slot();
    let data;
    try {
      const res = await fetch(API + pathAndQuery, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw Object.assign(new Error(`Artist info error (${res.status})`), { retry: res.status >= 500 || res.status === 429 });
      data = await res.json();
    } catch (e) {
      data = { error: { message: e.message, retry: e.retry !== false } };
    } finally {
      release();
    }
    if (data.error) {
      const busy = data.error.code === 4 || data.error.retry; // 4 = "Quota limit exceeded"
      if (busy && attempt < 4) {
        await new Promise((r) => setTimeout(r, 700 * attempt));
        return deezer(pathAndQuery, attempt + 1);
      }
      throw new Error(data.error.message || 'Artist info error');
    }
    return data;
  }

  // Deezer's artist search sometimes lists collaborations ("A & B") first;
  // look further down, then try finding the artist through one of their songs.
  async function findArtist(name) {
    const key = norm(name);
    const found = await deezer(`/search/artist?q=${encodeURIComponent(name)}&limit=25`);
    const hit = (found.data || []).find((a) => norm(a.name) === key);
    if (hit) return hit;
    const songs = await deezer(`/search/track?q=${encodeURIComponent(`artist:"${name}"`)}&limit=25`);
    const viaSong = (songs.data || []).map((t) => t.artist).find((a) => a && norm(a.name) === key);
    if (!viaSong) return null;
    // The song's artist record is short: fetch the full one (photo, fans).
    return deezer(`/artist/${viaSong.id}`).catch(() => viaSong);
  }

  async function wikipediaPhoto(name) {
    const title = encodeURIComponent(name.trim().replace(/\s+/g, '_'));
    const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`, {
      headers: { 'User-Agent': 'Neevora/1.0 (personal music app)', Accept: 'application/json' },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Wikipedia error (${res.status})`);
    const page = await res.json();
    if (page.type !== 'standard' || !MUSICIAN.test(page.description || '')) return null;
    return page.thumbnail?.source?.replace(/\/\d+px-/, '/600px-') || page.originalimage?.source || null;
  }

  // { name, photo, deezerId, related: [{ name, photo }] } or null when unknown.
  async function artistInfo(name) {
    const key = norm(name);
    if (!key) return null;
    const hit = await cache.get(key);
    // Found artists are kept a week; "not found" is re-checked after a day.
    if (hit && Date.now() - hit.t < (hit.v ? 7 * DAY : DAY)) return hit.v;
    if (inflight.has(key)) return inflight.get(key);

    const job = (async () => {
      const match = await findArtist(name);
      let v = null;
      if (match) {
        const rel = await deezer(`/artist/${match.id}/related?limit=12`).catch(() => ({ data: [] }));
        v = {
          name: match.name,
          photo: match.picture_xl || match.picture_big || null,
          deezerId: match.id,
          fans: match.nb_fan || 0,
          related: (rel.data || []).map((a) => ({ name: a.name, photo: a.picture_big || a.picture_medium || null })),
        };
        // Deezer's grey placeholder (no real photo) has an empty image ID: "/artist//".
        if (v.photo && /\/artist\/\//.test(v.photo)) v.photo = null;
      }
      // No photo yet: try Wikipedia (musicians only).
      if (!v?.photo) {
        const wiki = await wikipediaPhoto(name).catch(() => null);
        if (wiki) v = v ? { ...v, photo: wiki } : { name, photo: wiki, deezerId: null, fans: 0, related: [] };
      }
      await cache.set(key, { t: Date.now(), v });
      return v;
    })().finally(() => inflight.delete(key));

    inflight.set(key, job);
    return job;
  }

  return { artistInfo };
}
