// What the listener tells Neevora by listening: songs they hear through,
// songs they skip, and the songs, artists and genres they've hidden.
// Kept on this device only (nothing is sent anywhere). Used by the mood mixes,
// autoplay, Never Repeat mode and the player's "skip unwanted songs".
import { createStore, load, save } from '../lib/store.js';
import { settings } from './settings.js';

const KEY = 'neevora.signals';
const DAY = 24 * 60 * 60 * 1000;
const MAX_HEARD = 3000;
const MAX_SKIPS = 1000;

export const mainArtist = (s) => String(s || '').split(/,|&| x | feat\.?/i)[0].trim();
const artistKey = (s) => mainArtist(s).toLowerCase();
const allArtists = (s) =>
  String(s || '')
    .split(/,|&| x | feat\.?| ft\.? /i)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

// heard:  song id -> [last time, times, artist, genre]
// skips:  song id -> [times, last time];  artistSkips: artist -> [times, last time]
// hidden: songs [{id, title, artist}], artists [name], genres [name]
export const signals = createStore(
  load(KEY, { heard: {}, skips: {}, artistSkips: {}, hidden: { songs: [], artists: [], genres: [] }, prefs: { artists: {}, genres: {} } }),
);
let saveTimer;
signals.subscribe(() => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save(KEY, signals.get()), 400);
});

function trim(map, max, at) {
  const ids = Object.keys(map);
  if (ids.length <= max) return map;
  ids.sort((a, b) => at(map[a]) - at(map[b]));
  const out = { ...map };
  for (const id of ids.slice(0, ids.length - Math.floor(max * 0.9))) delete out[id];
  return out;
}

/* ---------- Listening ---------- */

// A song was listened to (30 seconds or more).
export function noteHeard(track) {
  if (!track?.id) return;
  const { heard } = signals.get();
  const old = heard[track.id];
  const next = { ...heard, [track.id]: [Date.now(), (old?.[1] || 0) + 1, artistKey(track.artist), track.genre || old?.[3] || ''] };
  signals.set({ heard: trim(next, MAX_HEARD, (e) => e[0]) });
}

// The listener moved on within the first 30 seconds.
export function noteSkip(track) {
  if (!track?.id) return;
  const { skips, artistSkips } = signals.get();
  const a = artistKey(track.artist);
  const s = skips[track.id];
  const as = artistSkips[a];
  signals.set({
    skips: trim({ ...skips, [track.id]: [(s?.[0] || 0) + 1, Date.now()] }, MAX_SKIPS, (e) => e[1]),
    artistSkips: a ? trim({ ...artistSkips, [a]: [(as?.[0] || 0) + 1, Date.now()] }, MAX_SKIPS, (e) => e[1]) : artistSkips,
  });
}

export const heardWithin = (id, days) => {
  const e = signals.get().heard[id];
  return Boolean(e && Date.now() - e[0] < days * DAY);
};

// Skips fade over a month, so a mood that passed doesn't hide an artist forever.
const fade = (e) => (e ? e[0] * Math.exp(-(Date.now() - e[1]) / (30 * DAY)) : 0);
export const songSkips = (id) => fade(signals.get().skips[id]);
export const artistSkipsOf = (artist) => fade(signals.get().artistSkips[artistKey(artist)]);

/* ---------- Hidden songs, artists and genres ---------- */

export function isHidden(track) {
  if (!track) return null;
  const { hidden } = signals.get();
  if (hidden.songs.some((s) => s.id === track.id)) return 'song';
  if (hidden.artists.length) {
    const names = allArtists(track.artist);
    if (hidden.artists.some((h) => names.includes(h.toLowerCase()))) return 'artist';
  }
  if (track.genre && hidden.genres.some((g) => g.toLowerCase() === String(track.genre).toLowerCase())) return 'genre';
  return null;
}

const setHidden = (fn) => signals.set((s) => ({ hidden: { ...s.hidden, ...fn(s.hidden) } }));
export const hideSong = (t) => setHidden((h) => ({ songs: [{ id: t.id, title: t.title, artist: t.artist }, ...h.songs.filter((s) => s.id !== t.id)].slice(0, 500) }));
export const unhideSong = (id) => setHidden((h) => ({ songs: h.songs.filter((s) => s.id !== id) }));
export const hideArtist = (name) => {
  const n = mainArtist(name);
  if (n) setHidden((h) => ({ artists: [n, ...h.artists.filter((a) => a.toLowerCase() !== n.toLowerCase())].slice(0, 200) }));
  return n;
};
export const unhideArtist = (name) => setHidden((h) => ({ artists: h.artists.filter((a) => a !== name) }));
export const toggleGenre = (g) =>
  setHidden((h) => ({ genres: h.genres.some((x) => x.toLowerCase() === g.toLowerCase()) ? h.genres.filter((x) => x.toLowerCase() !== g.toLowerCase()) : [...h.genres, g] }));

/* ---------- Never Repeat ---------- */

// Lists the listener made or chose themself play as they are; Never Repeat
// only applies to music Neevora picks (radios, mixes, charts, autoplay ...).
// Smart playlists (the listener set their rule) and daily mixes (built from
// songs they play, so Never Repeat would empty them) count as their own too.
const OWN_LIST = /^(liked|playlist:|album:|uploads|phone|recent|profile:|track:|originals|shared:|search|smart:|daily:)/;

// Why this song shouldn't play when the queue moves on to it (null = play it).
export function skipReason(track, source) {
  if (!track) return null;
  if (isHidden(track)) return 'hidden';
  const s = settings.get();
  if (s.neverRepeat && !OWN_LIST.test(source || '') && heardWithin(track.id, s.neverRepeatDays || 30)) return 'heard';
  return null;
}

/* ---------- Taste, for ranking ---------- */

// artist -> 0..1 (how much they're played), genre -> share of plays.
export function tasteWeights(liked = []) {
  const { heard } = signals.get();
  const artists = new Map();
  const genres = new Map();
  let total = 0;
  for (const e of Object.values(heard)) {
    const [t, n, a, g] = e;
    const w = n * Math.exp(-(Date.now() - t) / (90 * DAY)); // recent listening counts more
    if (a) artists.set(a, (artists.get(a) || 0) + w);
    if (g) genres.set(g, (genres.get(g) || 0) + w);
    total += w;
  }
  for (const t of liked) {
    const a = artistKey(t.artist);
    if (a) artists.set(a, (artists.get(a) || 0) + 1.5);
    if (t.genre) genres.set(t.genre, (genres.get(t.genre) || 0) + 1);
    total += 1;
  }
  const maxA = Math.max(1, ...artists.values());
  for (const [k, v] of artists) artists.set(k, v / maxA);
  for (const [k, v] of genres) genres.set(k, total ? v / total : 0);
  return { artists, genres };
}

export const artistWeight = (weights, artist) => weights.artists.get(artistKey(artist)) || 0;

/* ---------- "More like this" / "Less like this" (Why this song?) ---------- */

// prefs: artist -> -3..3, genre -> -3..3. Each tap moves it one step.
function nudge(kind, key, by) {
  if (!key) return;
  const k = String(key).toLowerCase();
  signals.set((s) => {
    const prefs = s.prefs || { artists: {}, genres: {} };
    const now = Math.max(-3, Math.min(3, (prefs[kind][k] || 0) + by));
    const next = { ...prefs[kind] };
    if (now) next[k] = now;
    else delete next[k];
    return { prefs: { ...prefs, [kind]: next } };
  });
}
export function moreLike(track) {
  nudge('artists', mainArtist(track?.artist), 1);
  if (track?.genre) nudge('genres', track.genre, 1);
}
export function lessLike(track) {
  nudge('artists', mainArtist(track?.artist), -1);
  if (track?.genre) nudge('genres', track.genre, -1);
}
export const artistPref = (artist) => (signals.get().prefs?.artists || {})[artistKey(artist)] || 0;
export const genrePref = (genre) => (genre ? (signals.get().prefs?.genres || {})[String(genre).toLowerCase()] || 0 : 0);

// Clears what Neevora learned (Settings → Recommendations).
export function resetLearning() {
  signals.set({ heard: {}, skips: {}, artistSkips: {}, prefs: { artists: {}, genres: {} } });
}
