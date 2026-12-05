// The listener's own listening history, kept on this device only (Memory Lane,
// Neevora Flow). A song joins once it has been listened to for 30 seconds
// (state/profile.js decides that). Nothing here is made up: a new listener
// simply has no history yet.
//
// Private listening (Settings → Privacy, or any song from the Private Vault):
// nothing is recorded at all — not here, not in Recently played, not in the
// recommendations, and no play is sent to the cloud.
import { createStore, load, save } from '../lib/store.js';
import { settings } from './settings.js';

const KEY = 'neevora.history';
const MAX_SONGS = 1500; // bounded: the least recently heard are dropped first
const MAX_TIMES = 40; // play times kept per song
const DAY = 24 * 60 * 60 * 1000;

// songs: id -> { t: slim track, n: plays, first, last, times: [ms, newest last],
//                m: { 'YYYY-MM': plays that month } (every play counted, for the year's Wrapped) }
export const history = createStore(load(KEY, { songs: {}, seeded: false }));
let timer;
history.subscribe(() => {
  clearTimeout(timer);
  timer = setTimeout(() => save(KEY, history.get()), 500);
});

// Private listening: the global switch, or a song played from the vault.
export const isPrivate = (track) => Boolean(settings.get().privateSession || track?.vault);

// Just what's needed to play the song again (state/player.js brings back its audio address).
export function slim(t) {
  const out = {};
  for (const k of ['id', 'title', 'artist', 'artistId', 'album', 'albumId', 'artwork', 'preview', 'duration', 'genre', 'year', 'explicit', 'videoId', 'audius', 'link', 'downloadable']) {
    if (t[k] != null && t[k] !== '') out[k] = t[k];
  }
  // Song files that live elsewhere: only https streams are worth keeping (blob/content addresses change).
  if (/^https:\/\//.test(t.src || '') && !t.id?.startsWith('com:')) out.src = t.src;
  return out;
}

export const monthKey = (at) => {
  const d = new Date(at);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
};
function bumpMonth(m, at) {
  const k = monthKey(at);
  const out = { ...(m || {}) };
  out[k] = (out[k] || 0) + 1;
  // Two years of months is plenty.
  const keys = Object.keys(out).sort();
  for (const old of keys.slice(0, Math.max(0, keys.length - 24))) delete out[old];
  return out;
}

export function noteListen(track, at = Date.now()) {
  if (!track?.id || isPrivate(track)) return;
  const songs = { ...history.get().songs };
  const old = songs[track.id];
  songs[track.id] = {
    t: slim(track),
    n: (old?.n || 0) + 1,
    first: old?.first || at,
    last: at,
    times: [...(old?.times || []), at].slice(-MAX_TIMES),
    m: bumpMonth(old?.m, at),
  };
  const ids = Object.keys(songs);
  if (ids.length > MAX_SONGS) {
    ids.sort((a, b) => songs[a].last - songs[b].last);
    for (const id of ids.slice(0, ids.length - MAX_SONGS)) delete songs[id];
  }
  history.set({ songs });
}

// One-time: bring in plays already saved with the profile (real history, newest 200).
export function seedFrom(plays) {
  if (history.get().seeded || !Array.isArray(plays)) return;
  const songs = { ...history.get().songs };
  for (const p of plays.slice().reverse()) {
    const at = Date.parse(p.at);
    if (!p.trackId || !at) continue;
    const t = slim({ ...p, id: p.trackId });
    const old = songs[p.trackId];
    songs[p.trackId] = { t: old?.t || t, n: (old?.n || 0) + 1, first: Math.min(old?.first || at, at), last: Math.max(old?.last || 0, at), times: [...(old?.times || []), at].sort((a, b) => a - b).slice(-MAX_TIMES) };
  }
  history.set({ songs, seeded: true });
}

export function clearHistory() {
  history.set({ songs: {}, seeded: true });
}

export const allSongs = () => Object.values(history.get().songs);
// Plays of one song between two times. Only the last 40 play times are kept per
// song, so for whole months the monthly counts are used too (whichever is larger).
export const playsWithin = (e, from, to = Date.now()) => {
  const byTimes = e.times.filter((x) => x >= from && x < to).length;
  if (!e.m) return byTimes;
  let byMonths = 0;
  for (const [k, n] of Object.entries(e.m)) {
    const [y, mo] = k.split('-').map(Number);
    const start = new Date(y, mo - 1, 1).getTime();
    const end = new Date(y, mo, 1).getTime();
    if (start >= from && end <= to) byMonths += n;
  }
  return Math.max(byTimes, byMonths);
};
export const daysAgo = (n) => Date.now() - n * DAY;
export { DAY };
