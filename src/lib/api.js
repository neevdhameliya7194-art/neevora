import { useEffect, useState } from 'react';
import { settings } from '../state/settings.js';
import { IS_APP } from './server.js';

// In the Android app, requests are answered on the phone (no PC needed).
const phone = IS_APP ? import('../app/backend.js') : null;

// This browser's private viewer ID (from the welcome screen), sent so the
// server knows the listener has a profile.
function viewerHeader() {
  try {
    const id = JSON.parse(localStorage.getItem('neevora.profile') || '{}').id;
    return id ? { 'X-Viewer': id } : {};
  } catch {
    return {};
  }
}

// Data Saver's "lighter browsing": smaller pictures and shorter lists.
// (Pictures: Apple's and Audius's own smaller sizes of the same image.)
function lighten(path, data) {
  if (!settings.get().liteData || !data || typeof data !== 'object') return data;
  const small = (u) => (typeof u === 'string' ? u.replace(/\/\d{3,4}x\d{3,4}(bb|cc)?\.(jpg|png|webp)/i, '/200x200$1.$2').replace(/\/(480x480|1000x1000)\.jpg/, '/150x150.jpg') : u);
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = k === 'artwork' || k === 'photo' || k === 'cover' ? small(x) : walk(x);
    return out;
  };
  const light = walk(data);
  if (path === '/search') for (const k of ['songs', 'albums', 'artists']) if (Array.isArray(light[k])) light[k] = light[k].slice(0, k === 'songs' ? 15 : 8);
  return light;
}

async function get(path, params = {}) {
  if (phone) return lighten(path, await (await phone).request('GET', path, { country: settings.get().country, ...params }));
  const url = new URL('/api' + path, location.origin);
  url.searchParams.set('country', settings.get().country);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v);
  let res;
  try {
    res = await fetch(url, { headers: viewerHeader() });
  } catch {
    throw new Error("Can't reach Neevora. Check your internet connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return lighten(path, data);
}

async function send(method, path, body) {
  if (phone) return (await phone).request(method, path, { country: settings.get().country }, body);
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      keepalive: method === 'POST' && path.endsWith('/plays'), // still sent if the tab is closing
    });
  } catch {
    throw Object.assign(new Error("Can't reach Neevora. Check your internet connection."), { offline: true });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

export const viewersApi = {
  create: (name, age, extra = {}) => send('POST', '/viewers', { name, age, ...extra }),
  get: (id) => send('GET', '/viewers/' + id),
  update: (id, patch) => send('PATCH', '/viewers/' + id, patch),
  remove: (id, body) => send('DELETE', '/viewers/' + id, body),
  play: (id, track, seconds, at) =>
    send('POST', `/viewers/${id}/plays`, {
      id: track.id,
      title: track.title,
      artist: track.artist,
      artistId: track.artistId,
      album: track.album,
      albumId: track.albumId,
      artwork: track.artwork,
      preview: track.preview,
      duration: track.duration,
      genre: track.genre,
      year: track.year,
      seconds,
      at,
    }),
  // Weekly stats and Music DNA (offset: this device's time zone).
  insights: (id, liked) => send('POST', `/viewers/${id}/insights`, { offset: new Date().getTimezoneOffset(), liked }),
};

export const api = {
  config: () => get('/config'),
  charts: () => get('/charts'),
  search: (q) => get('/search', { q }),
  album: (id) => get('/album/' + id),
  artist: (id) => get('/artist/' + id),
  youtube: (t, prefer = 'art') => get('/yt', { id: t.id, title: t.title, artist: t.artist, duration: t.duration, prefer }),
  lyrics: (t) => get('/lyrics', { id: t.id, title: t.title, artist: t.artist, album: t.album, duration: t.duration, genre: t.genre }),
  // AI (Neevora cloud): what every few lines mean; timed lyrics for free songs that have none.
  aiMeaning: (track, lines) => send('POST', '/ai-meaning', { id: track.id, title: track.title, artist: track.artist, lines }),
  // A song from a remembered line of its lyrics: [{ title, artist, checked }].
  aiFind: (line) => send('POST', '/ai-find', { line }),
  aiLyrics: (t) => send('POST', '/ai-lyrics', { id: t.id, title: t.title, duration: t.duration }),
  // The listening leaderboard (week | month | year | all), and whether you're on it.
  board: (period, year) => get('/board', { period, year }),
  boardShow: (show) => send('POST', '/board/me', { show }),
  radio: (name, artistId) => get('/radio', { name, artistId }),
  // Newest albums and singles of up to 10 artists (iTunes artist ids).
  latest: (ids) => get('/latest', { ids: ids.join(',') }),
  radios: () => get('/radios'),
  originals: () => get('/originals'),
  // Free full songs from Audius (artists allow streaming; they play in the background)
  audius: (genre = 'All') => get('/audius', { genre }),
  audiusSearch: (q) => get('/audius-search', { q }),
  // The artist's own upload of a catalog song on Audius, if there is one.
  audiusMatch: (t) => get('/audius-match', { title: t.title, artist: t.artist, duration: t.duration }),
  // Free full songs for a mood (verified artists only), e.g. { q: 'focus', genre: 'Lo-Fi' }
  audiusMood: ({ q, genre, mood }) => get('/audius-mood', { q, genre, mood }),
  // v=2: skips empty answers browsers may have saved from the first version.
  artistInfo: (name) => get('/artist-info', { name, v: 2 }),
  ytPlaylists: ({ category, q } = {}) => get('/ytplaylists', { category, q }),
  ytPlaylist: (id) => get('/ytplaylist/' + id),
  ytVideos: (ids) => get('/ytvideos', { ids: ids.join(',') }),
  // Podcasts & talks. YouTube (needs the key): playlist shelves per kind of talk,
  // and a search for long videos (length: 'long' | 'medium').
  ytTalks: (category) => get('/yttalks', { category }),
  ytEpisodes: (q, length = 'long') => get('/ytepisodes', { q, length }),
  // Open podcasts (RSS): Apple's top shows and search, and a show's episodes
  // (feed: its RSS address; id: Apple's id, used to find the feed when it's missing).
  podcastsTop: () => get('/podcasts/top'),
  podcastSearch: (q) => get('/podcasts/search', { q }),
  podcastFeed: ({ feed, id }) => get('/podcasts/feed', { url: feed || undefined, id: id || undefined }),
  // Another upload of a YouTube video that won't play (removed, blocked here).
  ytAlt: (t) => get('/ytalt', { id: t.videoId, title: t.title, artist: t.artist, duration: t.duration }),
  findSong: (q) => get('/findsong', { q }),
  mixes: (viewerId, liked) => get(`/viewers/${viewerId}/mixes`, { liked: liked.join('|') }),
  feedback: (body) => send('POST', '/feedback', body),
};

// Fetch-once-per-key hook with an in-memory cache.
const cache = new Map();
export function useApi(key, fn) {
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return;
    if (cache.has(key)) {
      setState({ key, data: cache.get(key), error: null });
      return;
    }
    let alive = true;
    fn().then(
      (data) => {
        cache.set(key, data);
        if (alive) setState({ key, data, error: null });
      },
      (err) => alive && setState({ key, data: null, error: err.message || 'Something went wrong' }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const retry = () => {
    setState({ key: null, data: null, error: null });
    setAttempt((n) => n + 1);
  };
  if (!key) return { data: null, loading: false, error: null, retry };
  if (state.key === key) return { data: state.data, error: state.error, loading: false, retry };
  if (cache.has(key)) return { data: cache.get(key), error: null, loading: false, retry };
  return { data: null, error: null, loading: true, retry };
}
