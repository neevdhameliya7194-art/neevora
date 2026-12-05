// Which catalog songs have the artist's own upload on Audius (core/audius.js
// decides, strictly: verified artist, same title and version, same length).
// Answers are remembered on this device, so a song is only looked up once in a
// while and the choice between Audius and YouTube is instant after that.
import { api } from '../lib/api.js';
import { load, save } from '../lib/store.js';

const KEY = 'neevora.audmatch';
const DAY = 24 * 60 * 60 * 1000;
const memory = load(KEY, {}); // song id -> { a: { src, link, artist } | null, t }
const failed = new Set(); // Audius versions that wouldn't play this session: YouTube for these
const pending = new Map();

// Songs from Apple's catalog (Neevora's own, Audius, Community, your songs and
// YouTube-playlist songs already know where they play from).
export const canMatch = (t) => Boolean(t && /^(\d+|sp:[A-Za-z0-9]{22}|tx:[a-f0-9]{16})$/.test(t.id || '') && !t.src && !t.videoId && t.duration > 0 && t.title && t.artist);

// Found matches are kept for two weeks, "not on Audius" for three days.
const fresh = (e) => Boolean(e && Date.now() - e.t < (e.a ? 14 : 3) * DAY);

function remember(id, a, t = Date.now()) {
  memory[id] = { a, t };
  const ids = Object.keys(memory);
  if (ids.length > 2000) {
    ids.sort((x, y) => memory[x].t - memory[y].t);
    for (const old of ids.slice(0, ids.length - 1500)) delete memory[old];
  }
  save(KEY, memory);
}

function lookup(track) {
  if (pending.has(track.id)) return pending.get(track.id);
  const p = api
    .audiusMatch(track)
    .then(({ track: m }) => {
      const a = m?.src ? { src: m.src, link: m.link, artist: m.artist } : null;
      remember(track.id, a);
      return a;
    })
    .finally(() => pending.delete(track.id));
  pending.set(track.id, p);
  return p;
}

// The Audius version of a catalog song, or null (then YouTube plays it).
// A slow or failed lookup never holds the song up for long.
export function audiusFor(track, wait = 3500) {
  if (!canMatch(track) || failed.has(track.id)) return Promise.resolve(null);
  const e = memory[track.id];
  if (fresh(e)) return Promise.resolve(e.a);
  return Promise.race([lookup(track).catch(() => null), new Promise((r) => setTimeout(() => r(null), wait))]);
}

// Look the next song up while this one plays, so it starts straight away.
export function prefetchMatch(track) {
  if (canMatch(track) && !failed.has(track.id) && !fresh(memory[track.id])) lookup(track).catch(() => {});
}

// The Audius version didn't play: YouTube for this song from now on (for a day).
export function forgetMatch(track) {
  failed.add(track.id);
  remember(track.id, null, Date.now() - 2 * DAY);
}

// Already known to have the artist's own Audius upload (no lookup).
export const knownOnAudius = (track) => Boolean(track && memory[track.id]?.a && !failed.has(track.id));
