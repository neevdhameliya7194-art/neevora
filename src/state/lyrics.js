// Lyrics for the song that's playing, plus the listener's lyrics choices.
import { createStore, load, save } from '../lib/store.js';
import { api } from '../lib/api.js';
import { parseLrc } from '../lib/lrc.js';
import { player } from './player.js';
import { settings } from './settings.js';

export const lyrics = createStore({ trackId: null, status: 'idle', versions: [], instrumental: false });

// script: which writing to show when both exist ('latin' = English letters).
// offsets: per-song timing nudges, in seconds (+ shows lyrics earlier).
const PREFS = 'neevora.lyrics';
export const lyricsPrefs = createStore(load(PREFS, { script: null, offsets: {} }));
lyricsPrefs.subscribe(() => save(PREFS, lyricsPrefs.get()));

const memo = new Map();

// The lyrics service sometimes fails once: try up to 3 times before giving up.
async function fetchLyrics(track) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await api.lyrics(track);
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      if (player.get().queue[player.get().index]?.id !== track.id) throw e; // song changed
    }
  }
}

async function loadFor(track) {
  if (!track) return lyrics.set({ trackId: null, status: 'idle', versions: [], instrumental: false });
  if (lyrics.get().trackId === track.id && lyrics.get().status !== 'error') return;
  if (memo.has(track.id)) return lyrics.set({ trackId: track.id, status: 'ready', ...memo.get(track.id) });
  // Songs on this device have no lyrics online.
  if (/^up:/.test(track.id || '')) return lyrics.set({ trackId: track.id, status: 'none', versions: [], instrumental: false });
  // Free Audius songs and Community songs: nobody has written their lyrics down,
  // so the Neevora cloud's AI writes timed lyrics from the song's own audio (once
  // per song, kept for everyone). It takes a little while the first time.
  const byAi = /^(com|aud):/.test(track.id || '');
  lyrics.set({ trackId: track.id, status: byAi ? 'writing' : 'loading', versions: [], instrumental: false });
  try {
    const r = byAi ? await api.aiLyrics(track) : await fetchLyrics(track);
    const versions = (r.versions || []).map((v) => ({
      ...v,
      lines: v.synced ? parseLrc(v.synced, track.duration / 1000) : null,
    }));
    const data = { versions, instrumental: !!r.instrumental };
    memo.set(track.id, data);
    if (player.get().queue[player.get().index]?.id === track.id) {
      lyrics.set({ trackId: track.id, status: versions.length ? 'ready' : 'none', ...data });
    }
  } catch {
    if (player.get().queue[player.get().index]?.id === track.id) lyrics.set({ trackId: track.id, status: 'error' });
  }
}

let lastId;
player.subscribe(() => {
  const t = player.get().queue[player.get().index];
  if ((t?.id || null) === lastId) return;
  lastId = t?.id || null;
  loadFor(t);
});
loadFor(player.get().queue[player.get().index]);

export const retryLyrics = () => {
  lyrics.set({ status: 'error' });
  loadFor(player.get().queue[player.get().index]);
};

// The version to show, following the listener's script choice.
export function pickVersion(versions, script) {
  if (!versions.length) return null;
  return versions.find((v) => v.script === script) || versions[0];
}

export function setScript(script) {
  lyricsPrefs.set({ script });
}

export function nudge(trackId, delta) {
  const offsets = { ...lyricsPrefs.get().offsets };
  const next = Math.round(((offsets[trackId] || 0) + delta) * 100) / 100;
  if (next) offsets[trackId] = Math.max(-30, Math.min(30, next));
  else delete offsets[trackId];
  lyricsPrefs.set({ offsets });
}

/* ---------- A smooth playback clock ----------
   The player reports its position a few times a second; for word-by-word
   highlighting we need it every frame, so we carry it forward in between. */
let base = { time: player.get().time, at: performance.now(), playing: player.get().playing };
player.subscribe(() => {
  const s = player.get();
  if (s.time !== base.time || s.playing !== base.playing) base = { time: s.time, at: performance.now(), playing: s.playing };
});

export function clock() {
  const s = player.get();
  if (!s.playing) return s.time;
  const rate = settings.get().speed || 1; // playback speed setting
  const ahead = ((performance.now() - base.at) / 1000) * rate;
  // Never far ahead of the player (reports come every 0.5 s, or every 1 s while casting).
  return base.time + Math.min(ahead, 1.25 * rate);
}

// The lyrics Neevora already shows for a song (Lyrics Meaning uses them), as
// plain text, or null. Nothing extra is fetched beyond the usual lyrics lookup.
export async function lyricsFor(track) {
  if (!track) return null;
  if (!memo.has(track.id)) await loadFor(track);
  const d = memo.get(track.id);
  const v = d && pickVersion(d.versions, lyricsPrefs.get().script);
  if (!v) return null;
  return { plain: v.plain || (v.lines || []).map((l) => l.text).filter(Boolean).join('\n') };
}
