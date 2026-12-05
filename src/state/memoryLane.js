// Memory Lane: songs from the listener's own past, worked out from the
// listening history on this device (state/history.js). No history, no lists:
// nothing is invented for new listeners.
import { library } from './library.js';
import { allSongs, DAY, playsWithin } from './history.js';
import { isHidden, mainArtist } from './signals.js';
import { shuffled } from '../lib/format.js';

const now = () => Date.now();
const MIN_SONGS = 5; // fewer than this: say so instead of a thin list

function lastMonthRange() {
  const d = new Date();
  const start = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
  const end = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const name = new Date(start).toLocaleDateString(undefined, { month: 'long' });
  return { start, end, name };
}

const ok = (e) => e?.t?.id && !isHidden(e.t);
const withNote = (e, note) => ({ ...e.t, why: [{ key: 'memory', text: note, weight: 1 }] });
const ago = (ms) => {
  const days = Math.round((now() - ms) / DAY);
  if (days < 60) return `${days} days ago`;
  const months = Math.round(days / 30);
  return months < 24 ? `${months} months ago` : `${Math.round(days / 365)} years ago`;
};

// All the Memory Lane lists: [{ id, title, text, tracks }] (only lists with enough songs).
export function memoryLane() {
  const songs = allSongs().filter(ok);
  const likedIds = new Set(library.get().liked.map((t) => t.id));
  const lists = [];
  const add = (id, title, text, tracks) => tracks.length >= MIN_SONGS && lists.push({ id, title, text, tracks: tracks.slice(0, 40) });

  // Loved (liked, or played 3+ times) but not heard for two months.
  add(
    'forgotten',
    'Songs You Forgot You Loved',
    'Favourites you have not played for over two months.',
    songs
      .filter((e) => (likedIds.has(e.t.id) || e.n >= 3) && e.last < now() - 60 * DAY)
      .sort((a, b) => b.n - a.n)
      .map((e) => withNote(e, `You played this ${e.n} time${e.n === 1 ? '' : 's'}; last ${ago(e.last)}`)),
  );

  const m = lastMonthRange();
  add(
    'last-month',
    `Your Most Played in ${m.name}`,
    `Counted from your plays in ${m.name}.`,
    songs
      .map((e) => ({ e, n: playsWithin(e, m.start, m.end) }))
      .filter((x) => x.n >= 2)
      .sort((a, b) => b.n - a.n)
      .map((x) => withNote(x.e, `${x.n} plays in ${m.name}`)),
  );

  add(
    'old-favorites',
    'Old Favorites',
    'Songs you have loved for a long time: first played over three months ago, and played often.',
    songs
      .filter((e) => e.first < now() - 90 * DAY && e.n >= 5)
      .sort((a, b) => b.n - a.n)
      .map((e) => withNote(e, `First played ${ago(e.first)}; ${e.n} plays`)),
  );

  add(
    'not-90',
    'Not Played for 90 Days',
    'Everything you have not heard in the last three months, most played first.',
    songs
      .filter((e) => e.last < now() - 90 * DAY)
      .sort((a, b) => b.n - a.n)
      .map((e) => withNote(e, `Last played ${ago(e.last)}`)),
  );

  // Artists they played most before the last 90 days, and much less since.
  const before = new Map();
  const lately = new Map();
  const tracksBy = new Map();
  const cut = now() - 90 * DAY;
  for (const e of songs) {
    const a = mainArtist(e.t.artist);
    if (!a) continue;
    before.set(a, (before.get(a) || 0) + e.times.filter((x) => x < cut).length);
    lately.set(a, (lately.get(a) || 0) + e.times.filter((x) => x >= cut).length);
    tracksBy.set(a, [...(tracksBy.get(a) || []), e]);
  }
  const previous = [...before.entries()]
    .filter(([a, n]) => n >= 4 && (lately.get(a) || 0) <= n / 4)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 8)
    .map(([artist, n]) => ({ artist, plays: n, recent: lately.get(artist) || 0, tracks: tracksBy.get(artist).sort((a, b) => b.n - a.n).map((e) => withNote(e, `${artist} was one of your top artists (${n} plays before the last three months)`)) }));

  // Throwback: a shuffle of the forgotten, old favourites and long-unheard songs.
  const seen = new Set();
  const pool = [];
  for (const l of lists.filter((x) => x.id !== 'last-month')) for (const t of l.tracks) if (!seen.has(t.id)) seen.add(t.id) && pool.push(t);
  for (const p of previous) for (const t of p.tracks.slice(0, 3)) if (!seen.has(t.id)) seen.add(t.id) && pool.push(t);
  const throwback = pool.length >= MIN_SONGS ? { id: 'throwback', title: 'Your Personal Throwback Mix', text: 'A shuffle of your old favourites and forgotten songs.', tracks: shuffled(pool).slice(0, 40) } : null;

  return { lists, previous, throwback, total: songs.length };
}
