// Smart Queue Doctor: checks the songs coming up and tidies them, safely.
//   - It only changes the play queue, never a saved playlist or Liked Songs.
//   - The song playing now and songs the listener added themself stay put
//     (a song added twice on purpose is left alone).
//   - Every fix can be undone.
// Finds: the same song twice, another version of a song already queued
// (remix, live, cover, sped-up … unless the queue is the listener's own list),
// songs that can't play (from another device, failed this session), hidden
// songs, songs skipped again and again, Never Repeat songs, and long runs of
// one artist (spread out, not removed).
import { createStore } from '../lib/store.js';
import { normText } from '../../core/moods.js';
import { failedSongs, player } from './player.js';
import { isHidden, mainArtist, songSkips, skipReason } from './signals.js';
import { settings } from './settings.js';

const VERSION = /\b(remix|remixed|mix|edit|live|unplugged|acoustic|cover|karaoke|instrumental|sped ?up|slowed|reverb|8d|lofi|lo-fi|reprise|version|mashup)\b/i;
const OWN_LIST = /^(liked|playlist:|album:|uploads|phone|recent|profile:|track:|originals|shared:|search|vault|smart:|daily:)/;

// "Song (Remix)" and "Song" -> the same base song.
const baseTitle = (t) => normText(String(t.title || '').replace(/\(.*?\)|\[.*?\]|- .*$/g, ''));
const songKey = (t) => baseTitle(t) + '|' + mainArtist(t.artist).toLowerCase();
const isVersion = (t) => VERSION.test(String(t.title || '').replace(/^[^([-]*/, '')) || /\b(remix|live|cover)\b/i.test(t.title || '');

export const doctor = createStore({ undo: null, last: null });

// -> { issues: [{ index, track, kind, text }], runs: n, healthy: bool }
export function examine(s = player.get()) {
  const issues = [];
  const own = OWN_LIST.test(s.source || '');
  const keep = (t) => t.added; // added by hand: never touched
  const seenId = new Set();
  const seenSong = new Map();
  s.queue.forEach((t, i) => {
    if (i <= s.index) {
      seenId.add(t.id);
      seenSong.set(songKey(t), t);
      return;
    }
    if (keep(t)) return;
    let kind = null;
    let text = '';
    if (seenId.has(t.id)) [kind, text] = ['duplicate', 'Already in the queue'];
    else if (t.missing) [kind, text] = ['unavailable', 'Saved on another device'];
    else if (failedSongs.has(t.id)) [kind, text] = ['unavailable', "Couldn't be played earlier"];
    else if (isHidden(t)) [kind, text] = ['blocked', 'You hid this ' + isHidden(t)];
    else if (skipReason(t, s.source) === 'heard') [kind, text] = ['blocked', 'Never Repeat: heard recently'];
    else if (!own && songSkips(t.id) >= 2) [kind, text] = ['disliked', 'You keep skipping this'];
    else if (!own && seenSong.has(songKey(t))) {
      const other = seenSong.get(songKey(t));
      [kind, text] = ['version', isVersion(t) || isVersion(other) ? 'Another version of a song already queued' : 'The same song, uploaded twice'];
    } else if (!own && settings.get().doctorRemixes && isVersion(t)) [kind, text] = ['version', 'A remix or other version'];
    seenId.add(t.id);
    if (!seenSong.has(songKey(t))) seenSong.set(songKey(t), t);
    if (kind) issues.push({ index: i, track: t, kind, text });
  });
  // One artist three times in a row (or more) in what's coming up.
  let runs = 0;
  const up = s.queue.slice(s.index + 1).filter((t, i) => !issues.some((x) => x.index === s.index + 1 + i));
  for (let i = 2; i < up.length; i++) {
    const a = mainArtist(up[i].artist).toLowerCase();
    if (a && a === mainArtist(up[i - 1].artist).toLowerCase() && a === mainArtist(up[i - 2].artist).toLowerCase()) runs++;
  }
  return { issues, runs, healthy: !issues.length && !runs };
}

// Spread an artist's songs out (order otherwise kept); hand-added songs keep their place.
function spread(list) {
  const out = [];
  const rest = list.slice();
  while (rest.length) {
    const prev = out.slice(-2).map((t) => mainArtist(t.artist).toLowerCase());
    let i = 0;
    if (prev.length === 2 && prev[0] === prev[1] && !rest[0].added) {
      const j = rest.findIndex((t) => mainArtist(t.artist).toLowerCase() !== prev[1]);
      if (j > 0) i = j;
    }
    out.push(rest.splice(i, 1)[0]);
  }
  return out;
}

// Applies the fixes; returns what changed. Undo with undoFix().
export function fix(report = examine()) {
  const s = player.get();
  const drop = new Set(report.issues.map((x) => x.index));
  const before = { queue: s.queue, index: s.index, original: s.original };
  const head = s.queue.slice(0, s.index + 1);
  const kept = s.queue.slice(s.index + 1).filter((_, i) => !drop.has(s.index + 1 + i));
  const tail = spread(kept);
  const removed = drop.size;
  const moved = tail.filter((t, i) => t !== kept[i]).length;
  if (!removed && !moved) return { removed: 0, moved: 0 };
  player.set({ queue: [...head, ...tail], original: s.original ? s.original.filter((t) => !report.issues.some((x) => x.track === t)) : null });
  const result = { removed, moved, at: Date.now() };
  doctor.set({ undo: before, last: result });
  return result;
}

export function undoFix() {
  const u = doctor.get().undo;
  if (!u) return false;
  const s = player.get();
  // Only if the same song is still playing, so undo never jumps the music around.
  if (s.queue[s.index]?.id !== u.queue[u.index]?.id) return false;
  player.set({ queue: u.queue, index: u.index, original: u.original });
  doctor.set({ undo: null });
  return true;
}

// Automatic tidy-up for queues Neevora made (radios, mixes, Flow…), when the
// listener has "Tidy queues automatically" on (Settings → Playback).
let lastQueue = null;
player.subscribe(() => {
  const s = player.get();
  if (s.queue === lastQueue) return;
  const fresh = lastQueue === null || s.queue.length !== lastQueue.length || s.queue[0] !== lastQueue[0];
  lastQueue = s.queue;
  if (!fresh || settings.get().doctorAuto === false || OWN_LIST.test(s.source || '')) return;
  const report = examine(s);
  if (report.issues.length) {
    queueMicrotask(() => {
      const r = fix(report);
      lastQueue = player.get().queue;
      if (r.removed) doctor.set({ last: { ...r, auto: true } });
    });
  }
});
