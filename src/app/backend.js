// Neevora's "server", running on the phone (Android app only).
// It answers the same requests as the PC server (server/api.js), so every
// screen works unchanged, but without needing the PC:
//   - charts, search, albums, artists, radios, mixes: Apple's public catalog
//   - artist photos: Deezer / Wikipedia;  lyrics: LRCLIB
//   - Neevora Originals: carried inside the app (play offline)
//   - profile, history and stats: kept on the phone
//   - full YouTube songs, YouTube playlists, the owner's sheets: the free cloud helper
import { createArtists } from '../../core/artists.js';
import { createCatalog } from '../../core/catalog.js';
import { createAudius, AUDIUS_GENRES } from '../../core/audius.js';
import { createLyrics } from '../../core/lyrics.js';
import { createOriginals, ALBUM_ID } from '../../core/originals.js';
import { PLAYLIST_CATEGORIES } from '../../core/ytplaylists.js';
import { TALK_CATEGORIES } from '../../core/talks.js';
import { createDirectory, parseFeed, publicFeedUrl } from '../../core/podcasts.js';
import { alreadySaved, playRecord, playTime, statsFor, tasteFor, validateProfile } from '../../core/taste.js';
import { insightsFor } from '../../core/insights.js';
import originalsCatalog from '../../media/originals/catalog.json';
import seed from './seed.json';
import { phoneFetch } from './http.js';
import { phoneCache } from './cache.js';
import { cloudGet, cloudPost, flush, hasCloud, queue } from './cloud.js';

const { artistInfo } = createArtists({ fetch: phoneFetch, cache: phoneCache('artists', 400) });
const { findLyrics } = createLyrics({ fetch: phoneFetch, cache: phoneCache('lyrics', 120) });
const catalog = createCatalog({ fetch: phoneFetch, artistInfo });
const originals = createOriginals(() => originalsCatalog.songs || []);
const audius = createAudius({ fetch: phoneFetch });
const podcastDir = createDirectory({ fetch: phoneFetch });

const fail = (status, message) => Object.assign(new Error(message), { status });

/* ---------- Instant home page ----------
   Charts, artist radios and free music are shown at once from what the phone
   saved last time (or, on the very first open, from the snapshot packed into
   the app), then quietly refreshed in the background when they're older than
   30 minutes. So the home page never waits on the network. */
const saved = phoneCache('home', 40);
const FRESH = 30 * 60 * 1000;
const refreshing = new Map();
function instant(key, fromSeed, load) {
  const refresh = () => {
    if (refreshing.has(key)) return refreshing.get(key);
    const job = load()
      .then((v) => {
        saved.set(key, { t: Date.now(), v });
        return v;
      })
      .finally(() => refreshing.delete(key));
    refreshing.set(key, job);
    return job;
  };
  const hit = saved.get(key) || (fromSeed ? { t: seed.t || 0, v: fromSeed } : null);
  if (!hit) return refresh();
  if (Date.now() - hit.t > FRESH) refresh().catch(() => {});
  return Promise.resolve(hit.v);
}

/* ---------------- The viewer's profile, on this phone ---------------- */
const ME = 'neevora.me';
const MAX_HISTORY = 2000;
const loadMe = () => {
  try {
    return JSON.parse(localStorage.getItem(ME) || 'null');
  } catch {
    return null;
  }
};
const saveMe = (me) => {
  try {
    if (me) localStorage.setItem(ME, JSON.stringify(me));
    else localStorage.removeItem(ME);
  } catch {
    // Storage full: keep the newest half of the history.
    if (me?.history?.length > 100) {
      me.history = me.history.slice(-Math.floor(me.history.length / 2));
      saveMe(me);
    }
  }
};
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

function mine(id) {
  const me = loadMe();
  if (!me || me.id !== id) throw fail(404, 'Profile not found');
  return me;
}
const profileOf = (me) => ({
  id: me.id,
  name: me.name,
  age: me.age,
  joined: me.joined,
  stats: statsFor(me.history),
  history: me.history.slice(-200).reverse(), // newest first
});
// The owner's viewer sheet (in the cloud) gets the name, age and plays.
// (A new name or age needs the signed-in account's proof.)
const syncProfile = (me) => queue('POST', '/viewers', { id: me.id, name: me.name, age: me.age, joined: me.joined }, { auth: true });

function viewers(method, parts, params, body) {
  const [, id, sub] = parts;
  if (!id && method === 'POST') {
    const { name, age } = validateProfile(body || {});
    // Signing in on another device brings the account's profile ID (and join date).
    const given = /^[a-f0-9]{32}$/.test(body?.id || '') ? body.id : null;
    const old = loadMe();
    if (given && old?.id === given) {
      Object.assign(old, { name, age });
      saveMe(old);
      return profileOf(old);
    }
    const joined = given && /^\d{4}-\d{2}-\d{2}T/.test(body?.joined || '') ? body.joined : new Date().toISOString();
    const me = { id: given || newId(), name, age, joined, history: [] };
    saveMe(me);
    syncProfile(me);
    return profileOf(me);
  }
  if (id && sub === 'mixes' && method === 'GET') {
    const me = mine(id);
    const liked = String(params.liked || '')
      .split('|')
      .map((s) => s.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 5);
    return catalog.mixesFor(id, tasteFor(me.history), params.country, liked);
  }
  if (id && !sub && method === 'GET') return profileOf(mine(id));
  if (id && sub === 'insights' && method === 'POST') {
    const me = mine(id);
    const liked = Array.isArray(body?.liked) ? body.liked.slice(0, 200) : [];
    return insightsFor(me.history, { offset: Number(body?.offset) || 0, liked });
  }
  if (id && !sub && method === 'PATCH') {
    const me = mine(id);
    Object.assign(me, validateProfile({ name: body?.name ?? me.name, age: body?.age ?? me.age }));
    saveMe(me);
    syncProfile(me);
    return profileOf(me);
  }
  if (id && !sub && method === 'DELETE') {
    mine(id);
    saveMe(null);
    queue('DELETE', '/viewers/' + id, body?.idToken ? { idToken: body.idToken } : null);
    return { ok: true };
  }
  if (id && sub === 'plays' && method === 'POST') {
    const me = mine(id);
    const play = playRecord(body, playTime(body?.at));
    if (alreadySaved(me.history, play)) return { ok: true, plays: me.history.length };
    me.history.push(play);
    if (me.history.length > MAX_HISTORY) me.history.splice(0, me.history.length - MAX_HISTORY);
    saveMe(me);
    queue('POST', '/plays', { viewer: id, play: { ...play, id: play.trackId } });
    return { ok: true, plays: me.history.length };
  }
  throw fail(405, 'Not allowed');
}

/* ---------------- YouTube (through the cloud helper) ---------------- */
async function youtube(path, viewer) {
  try {
    return await cloudGet(path, viewer);
  } catch (e) {
    // The cloud doesn't know this profile yet (made while offline): send it, then try again.
    if (e.status === 401) {
      const me = loadMe();
      if (me) {
        syncProfile(me);
        await flush();
        return cloudGet(path, viewer);
      }
    }
    throw e;
  }
}

/* ---------------- Open podcasts (RSS) ----------------
   In the Android app the phone reads a show's feed itself (Android's own HTTP
   client can reach any site). The website asks the cloud helper, which reads
   it for the browser (worker/src/podcasts.js). Kept 30 minutes. */
const NATIVE = typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();
const feedMemo = new Map();
async function podcastFeed(params, country) {
  const pid = /^(\d{1,15}|[a-f0-9]{16})$/.test(params.id || '') ? params.id : null;
  let raw = String(params.url || '');
  // A show from Apple's chart comes without its feed address: look it up.
  if (!raw && /^\d+$/.test(pid || '')) raw = (await podcastDir.lookup(pid, country))?.feed || '';
  const url = publicFeedUrl(raw);
  if (!url) throw fail(404, "Couldn't find this podcast's feed");
  const k = url + '|' + (pid || '');
  const hit = feedMemo.get(k);
  if (hit && Date.now() - hit.t < 30 * 60 * 1000) return hit.v;
  let v;
  if (NATIVE || !hasCloud()) {
    const r = await phoneFetch(url, { headers: { Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5' } });
    if (!r.ok) throw fail(502, r.status === 404 || r.status === 410 ? 'This podcast feed no longer exists' : `The podcast's site answered ${r.status}`);
    // Big shows' feeds reach 8 MB: past 12 MB only the first part (the newest episodes) is read.
    const xml = (await r.text()).slice(0, 12 * 1024 * 1024);
    v = parseFeed(xml, { feed: url, id: pid });
  } else {
    v = await cloudGet('/podcast/feed?' + new URLSearchParams({ url, ...(pid ? { id: pid } : {}) }));
  }
  feedMemo.set(k, { t: Date.now(), v });
  if (feedMemo.size > 30) feedMemo.delete(feedMemo.keys().next().value);
  return v;
}

/* ---------------- Requests ---------------- */
export async function request(method, path, params = {}, body = null) {
  const parts = path.split('/').filter(Boolean);
  const id = parts[1];
  const country = /^[a-z]{2}$/.test(params.country || '') ? params.country : 'in';
  if (parts[0] === 'viewers') return viewers(method, parts, { ...params, country }, body);

  switch (parts[0]) {
    case 'config':
      return { youtube: hasCloud(), version: 'app-' + __NEEVORA_VERSION__ };
    case 'charts':
      return instant('charts:' + country, seed.charts?.[country], () => catalog.charts(country));
    case 'search': {
      const term = String(params.q || '').trim().slice(0, 100);
      if (!term) throw fail(400, 'Type something to search');
      return originals.mergeSearch(term, await catalog.search(term, country));
    }
    case 'findsong': {
      const term = String(params.q || '').trim().slice(0, 160);
      if (!term) throw fail(400, 'Missing song');
      return catalog.findSong(term, country);
    }
    case 'originals':
      return { tracks: originals.tracks() };
    case 'audius':
      return {
        tracks: await instant('audius:' + (params.genre || 'All'), seed.audius?.[params.genre || 'All'], () => audius.trending(params.genre || 'All')),
        genres: AUDIUS_GENRES,
      };
    case 'audius-search': {
      const term = String(params.q || '').trim().slice(0, 80);
      return { tracks: term.length >= 2 ? await audius.search(term) : [] };
    }
    case 'audius-mood':
      return { tracks: await audius.mood({ query: String(params.q || '').slice(0, 60), genre: String(params.genre || '').slice(0, 30), mood: String(params.mood || '').slice(0, 30) }) };
    case 'audius-match':
      return { track: await audius.match({ title: String(params.title || '').slice(0, 200), artist: String(params.artist || '').slice(0, 200), duration: Number(params.duration) || 0 }) };
    case 'album':
      if (id === ALBUM_ID) {
        const a = originals.album();
        if (!a) throw fail(404, 'Album not found');
        return a;
      }
      if (!/^\d+$/.test(id || '')) throw fail(400, 'Bad album id');
      return catalog.album(id, country);
    case 'artist':
      if (/^own-[a-z0-9-]+$/.test(id || '')) {
        const a = originals.artist(id);
        if (!a) throw fail(404, 'Artist not found');
        return a;
      }
      if (!/^\d+$/.test(id || '')) throw fail(400, 'Bad artist id');
      return catalog.artist(id, country);
    case 'latest': {
      const ids = String(params.ids || '').split(',').filter((x) => /^\d{1,12}$/.test(x)).slice(0, 10);
      return catalog.latest(ids, country);
    }
    case 'radio': {
      const name = String(params.name || '').trim().slice(0, 80);
      if (!name) throw fail(400, 'Missing artist');
      const itunesId = /^\d+$/.test(params.artistId || '') ? params.artistId : null;
      const r = await catalog.radio(name, country, itunesId);
      if (!r.photo) {
        const info = await artistInfo(r.name).catch(() => null);
        if (info) Object.assign(r, { photo: info.photo, related: r.related.length ? r.related : info.related });
      }
      return r;
    }
    case 'radios':
      return { radios: await instant('radios:' + country, seed.radios?.[country], () => catalog.popularRadios(country)) };
    case 'artist-info': {
      const name = String(params.name || '').trim().slice(0, 80);
      if (!name) throw fail(400, 'Missing artist');
      let info;
      try {
        info = await artistInfo(name);
      } catch {
        throw fail(503, 'Artist photo unavailable right now');
      }
      return { name, photo: info?.photo || null };
    }
    case 'lyrics': {
      const trackId = String(params.id || '');
      const title = String(params.title || '').slice(0, 200);
      if (trackId.startsWith('own:')) return originals.lyrics(trackId);
      // Independent Audius songs are rarely in the lyrics database; a title match would show someone else's words.
      if (trackId.startsWith('aud:')) return { versions: [], instrumental: false };
      if (trackId.startsWith('pod:')) return { versions: [], instrumental: false }; // podcast episodes have no lyrics
      // Catalog songs, YouTube-playlist songs and songs stored on the phone (by their tags).
      if (!/^(\d+|yt:[\w-]{11}|sp:[A-Za-z0-9]{22}|tx:[a-f0-9]{16}|aud:[\w-]{1,40}|loc:\d{1,20})$/.test(trackId) || !title) throw fail(400, 'Missing song details');
      return findLyrics({
        id: trackId,
        title,
        artist: String(params.artist || '').slice(0, 200),
        album: String(params.album || '').slice(0, 200),
        duration: Number(params.duration) || 0,
        genre: String(params.genre || '').slice(0, 60),
      });
    }
    // The listening leaderboard (Neevora cloud, worker/src/board.js).
    case 'board': {
      if (!hasCloud()) throw fail(503, 'The leaderboard needs the Neevora cloud');
      const viewer = loadMe()?.id;
      if (parts[1] === 'me') {
        if (!viewer) throw fail(401, 'Please tell us your name and age');
        try {
          return await cloudPost('/board/me', { show: Boolean(body?.show) }, viewer);
        } catch (e) {
          // The cloud doesn't know this profile yet (made while offline): send it, then try again.
          if (e.status !== 401) throw e;
          syncProfile(loadMe());
          await flush();
          return cloudPost('/board/me', { show: Boolean(body?.show) }, viewer);
        }
      }
      const period = ['week', 'month', 'year', 'all'].includes(params.period) ? params.period : 'week';
      const year = /^\d{4}$/.test(String(params.year || '')) ? '&year=' + params.year : '';
      // Like YouTube: a profile the cloud doesn't know yet is sent first, then asked again.
      return youtube('/board?period=' + period + year, viewer);
    }
    case 'ai-meaning':
    case 'ai-find':
    case 'ai-lyrics': {
      if (!hasCloud()) throw fail(503, 'This needs the Neevora cloud');
      if (method !== 'POST') throw fail(405, 'Not allowed');
      const viewer = loadMe()?.id;
      if (!viewer) throw fail(401, 'Please tell us your name and age');
      const path = { 'ai-meaning': '/ai/meaning', 'ai-find': '/ai/find', 'ai-lyrics': '/ai/lyrics' }[parts[0]];
      try {
        return await cloudPost(path, body, viewer);
      } catch (e) {
        // The cloud doesn't know this profile yet: send it, then try again.
        if (e.status !== 401) throw e;
        syncProfile(loadMe());
        await flush();
        return cloudPost(path, body, viewer);
      }
    }
    case 'yt': {
      if (!hasCloud()) return { videoIds: [], error: 'disabled' };
      const viewer = loadMe()?.id;
      if (!viewer) throw fail(401, 'Please tell us your name and age to listen');
      const q = new URLSearchParams({
        id: params.id,
        title: params.title,
        artist: params.artist || '',
        duration: String(params.duration || 0),
        prefer: params.prefer === 'video' ? 'video' : 'art',
      });
      try {
        return await youtube('/yt?' + q, viewer);
      } catch (e) {
        if (e.status === 401) throw e;
        return { videoIds: [], error: e.status === 429 ? 'quota' : 'failed' };
      }
    }
    case 'ytplaylists': {
      if (!hasCloud()) return { playlists: [], disabled: true, categories: PLAYLIST_CATEGORIES };
      const q = new URLSearchParams();
      if (params.q) q.set('q', String(params.q).slice(0, 80));
      if (params.category) q.set('category', params.category);
      return youtube('/ytplaylists?' + q, loadMe()?.id);
    }
    case 'ytvideos': {
      if (!hasCloud()) throw fail(503, 'YouTube Mixes need the Neevora cloud');
      const ids = String(params.ids || '')
        .split(',')
        .filter((v) => /^[\w-]{11}$/.test(v))
        .slice(0, 50);
      return youtube('/ytvideos?ids=' + ids.join(','), loadMe()?.id);
    }
    case 'ytalt': {
      if (!hasCloud()) return { videoIds: [] };
      if (!/^[\w-]{11}$/.test(params.id || '')) throw fail(400, 'Bad video id');
      const q = new URLSearchParams({ id: params.id, title: String(params.title || '').slice(0, 200), artist: String(params.artist || '').slice(0, 120), duration: String(params.duration || 0) });
      return youtube('/ytalt?' + q, loadMe()?.id);
    }
    // Podcasts & talks from YouTube (core/talks.js, answered by the cloud: it holds the key).
    case 'yttalks':
      if (!hasCloud()) return { playlists: [], disabled: true, categories: TALK_CATEGORIES };
      return youtube('/yttalks?' + new URLSearchParams({ category: String(params.category || '').slice(0, 30) }), loadMe()?.id);
    case 'ytepisodes': {
      if (!hasCloud()) return { episodes: [], disabled: true };
      const term = String(params.q || '').trim().slice(0, 80);
      if (!term) throw fail(400, 'Type something to search');
      return youtube('/ytepisodes?' + new URLSearchParams({ q: term, length: params.length === 'medium' ? 'medium' : 'long' }), loadMe()?.id);
    }
    // Open podcasts (RSS): Apple's free directory, and each show's own feed.
    case 'podcasts': {
      if (id === 'top') return { podcasts: await podcastDir.top(country) };
      if (id === 'search') {
        const term = String(params.q || '').trim().slice(0, 100);
        return { podcasts: term.length >= 2 ? await podcastDir.search(term, country) : [] };
      }
      if (id === 'feed') return podcastFeed(params, country);
      throw fail(404, 'Unknown endpoint');
    }
    case 'ytplaylist':
      if (!/^[\w-]{10,64}$/.test(id || '')) throw fail(400, 'Bad playlist id');
      if (!hasCloud()) throw fail(503, 'YouTube playlists need the Neevora cloud');
      return youtube('/ytplaylist/' + id, loadMe()?.id);
    case 'feedback': {
      if (method !== 'POST') throw fail(405, 'Not allowed');
      const message = String(body?.message || '').trim();
      if (message.length < 3) throw fail(400, 'Please write a few words');
      queue('POST', '/feedback', body);
      return { ok: true };
    }
    default:
      throw fail(404, 'Unknown endpoint');
  }
}
