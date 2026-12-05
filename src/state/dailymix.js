// Daily mixes: 4–6 playlists made fresh every day from the listener's own
// listening on this device (the last 60 days count most) and liked songs.
// Each mix gathers a few artists that go together (same genre or language),
// half songs the listener already plays and half new ones from those artists
// and similar artists (their artist radio). Plus "Forgotten favourites":
// songs played a lot that haven't been heard for a month.
//
// Built once a day: first from the listener's own songs (instantly, no
// internet), then each mix gets its new songs, one mix at a time, a few
// seconds apart (the music catalog allows only so many lookups a minute).
import { api } from '../lib/api.js';
import { createStore, load, save } from '../lib/store.js';
import { langOf } from '../../core/moods.js';
import { allSongs, DAY } from './history.js';
import { library } from './library.js';
import { isHidden, mainArtist, songSkips } from './signals.js';
import { settings } from './settings.js';
import { hasProfile } from './profile.js';

const KEY = 'neevora.dailymix';
const SIZE = 30;
const MAX_MIXES = 6;
export const COLORS = ['#8a3ffc', '#d935c6', '#ff4fbf', '#1c7ed6', '#0ca678', '#f08c00', '#e03131'];

export const dailyMixes = createStore(load(KEY, { day: '', mixes: [], status: 'idle' }));
dailyMixes.subscribe(() => {
  const { day, mixes } = dailyMixes.get();
  save(KEY, { day, mixes, status: 'ready' });
});

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const norm = (s) => String(s || '').toLowerCase().trim();

// The same shuffle every time on the same day (a mix doesn't reorder itself on each visit).
function seeded(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const shuffle = (list, rnd) => {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const playable = (t) => t?.id && !t.vault && !t.id.startsWith('up:') && !t.id.startsWith('loc:') && !isHidden(t) && songSkips(t.id) < 2 && !(t.explicit && settings.get().noExplicit);

// Every song the listener has, with how much it counts now.
function ownSongs(now = Date.now()) {
  const out = new Map();
  for (const e of allSongs()) {
    if (!playable(e.t)) continue;
    let w = 0;
    for (const at of e.times) {
      const age = (now - at) / DAY;
      if (age <= 60) w += 1 - age / 90; // the last 60 days, newer counts more
    }
    out.set(e.t.id, { t: e.t, w, n: e.n, last: e.last });
  }
  for (const t of library.get().liked) {
    if (!playable(t)) continue;
    const had = out.get(t.id);
    if (had) had.w += 1.5;
    else out.set(t.id, { t, w: 1.5, n: 0, last: 0 });
  }
  return [...out.values()];
}

// Artists that go together: the listener's top artists, each with up to two
// more of their artists that share its genre or language.
function groups(songs) {
  const artists = new Map();
  for (const s of songs) {
    const name = mainArtist(s.t.artist);
    if (!name) continue;
    const a = artists.get(norm(name)) || { name, id: null, w: 0, songs: [], genres: new Map(), langs: new Map(), art: null };
    a.w += s.w;
    a.songs.push(s);
    if (!a.id && s.t.artistId && /^\d+$/.test(String(s.t.artistId))) a.id = String(s.t.artistId);
    if (!a.art && s.t.artwork) a.art = s.t.artwork;
    if (s.t.genre) a.genres.set(s.t.genre, (a.genres.get(s.t.genre) || 0) + 1);
    const l = langOf(s.t);
    if (l) a.langs.set(l, (a.langs.get(l) || 0) + 1);
    artists.set(norm(name), a);
  }
  const top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  const ranked = [...artists.values()].filter((a) => a.w > 0).sort((x, y) => y.w - x.w);
  for (const a of ranked) {
    a.genre = top(a.genres);
    a.lang = top(a.langs);
  }
  const used = new Set();
  const out = [];
  for (const seed of ranked) {
    if (out.length >= MAX_MIXES - 1) break;
    if (used.has(norm(seed.name))) continue;
    used.add(norm(seed.name));
    const friends = ranked.filter((a) => !used.has(norm(a.name)) && ((seed.genre && a.genre === seed.genre) || (seed.lang && a.lang === seed.lang))).slice(0, 2);
    friends.forEach((a) => used.add(norm(a.name)));
    const members = [seed, ...friends];
    const own = members.flatMap((a) => a.songs);
    if (own.length < 4) continue; // too few of their songs for a mix of its own
    out.push({ seed, members, own });
  }
  return out;
}

// Today's mixes from the listener's own songs only (no internet needed).
function buildOwn(day) {
  const now = Date.now();
  const songs = ownSongs(now);
  if (songs.filter((s) => s.w > 0).length < 8) return [];
  const rnd = seeded(day);
  const mixes = groups(songs).map((g, i) => {
    const own = shuffle(g.own.sort((a, b) => b.w - a.w).slice(0, 25), rnd).slice(0, SIZE / 2 + 3).map((s) => s.t);
    return {
      n: i + 1,
      title: `Daily Mix ${i + 1}`,
      artists: g.members.map((a) => a.name),
      seed: { name: g.seed.name, id: g.seed.id },
      art: g.seed.art,
      color: COLORS[i % COLORS.length],
      own: own.map((t) => t.id),
      tracks: own,
      fresh: false,
    };
  });
  // Forgotten favourites: played 3+ times, not heard for 30 days.
  const forgotten = songs
    .filter((s) => s.n >= 3 && s.last && now - s.last > 30 * DAY)
    .sort((a, b) => b.n - a.n)
    .slice(0, SIZE)
    .map((s) => s.t);
  if (forgotten.length >= 6) {
    mixes.push({
      n: mixes.length + 1,
      title: 'Forgotten favourites',
      artists: [...new Set(forgotten.map((t) => mainArtist(t.artist)))].slice(0, 3),
      art: forgotten[0].artwork,
      color: '#f08c00',
      own: forgotten.map((t) => t.id),
      tracks: shuffle(forgotten, rnd),
      fresh: true, // nothing to add: these are all the listener's own
      forgotten: true,
    });
  }
  return mixes;
}

// Own songs and new ones, taking turns (one of each), no song twice.
function blend(own, fresh, rnd) {
  const out = [];
  const seen = new Set();
  const keyOf = (t) => norm(t.title).replace(/\(.*?\)|\[.*?\]/g, '').trim() + '|' + norm(mainArtist(t.artist));
  const add = (t) => {
    if (!t || !playable(t) || seen.has(t.id) || seen.has(keyOf(t))) return;
    seen.add(t.id);
    seen.add(keyOf(t));
    out.push(t);
  };
  const a = own.slice();
  const b = shuffle(fresh, rnd);
  while ((a.length || b.length) && out.length < SIZE) {
    add(a.shift());
    add(b.shift());
  }
  return out.slice(0, SIZE);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let running = null;
// Each artist radio is several catalog lookups, and the catalog allows only
// about 20 a minute: the mixes get their new songs well apart, and a mix that
// failed waits a while before it's tried again (not on every visit to Home).
const GAP = 22000;
const RETRY_AFTER = 20 * 60 * 1000;

const waiting = (m, now = Date.now()) => !m.fresh && !(m.triedAt && now - m.triedAt < RETRY_AFTER);

// Adds new songs to each mix that doesn't have them yet, one mix at a time.
async function enrich(day) {
  const rnd = seeded(day + ':fresh');
  let first = true;
  for (let i = 0; i < dailyMixes.get().mixes.length; i++) {
    const m = dailyMixes.get().mixes[i];
    if (dailyMixes.get().day !== day) return;
    if (!waiting(m) || !hasProfile()) continue;
    if (!first) await wait(GAP);
    first = false;
    if (dailyMixes.get().day !== day) return;
    let patch;
    try {
      const r = await api.radio(m.seed.name, m.seed.id || undefined);
      const ownIds = new Set(m.own);
      const fresh = (r.tracks || []).filter((t) => !ownIds.has(t.id));
      patch = { tracks: blend(m.tracks.filter((t) => ownIds.has(t.id)), fresh, rnd), fresh: true };
    } catch (e) {
      // No songs for this artist: that's today's answer. Offline or the catalog
      // is busy: the mix keeps the listener's own songs and is tried again later.
      patch = e?.status === 404 ? { fresh: true } : { triedAt: Date.now() };
    }
    // The day may have changed (and the mixes been rebuilt) while waiting.
    const st = dailyMixes.get();
    if (st.day !== day || st.mixes[i]?.n !== m.n || st.mixes[i]?.title !== m.title) return;
    dailyMixes.set((s) => ({ mixes: s.mixes.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  }
}

function startEnrich(day) {
  if (running) return;
  running = enrich(day).finally(() => {
    running = null;
    // Midnight passed while it ran: today's mixes get their turn.
    if (dailyMixes.get().day !== day) ensureDailyMixes();
  });
}

// Makes today's mixes if they aren't made yet (call it whenever Home opens).
export function ensureDailyMixes() {
  if (!hasProfile()) return; // signed out: nothing is made (or looked up)
  const day = today();
  const s = dailyMixes.get();
  if (s.day === day && s.mixes.length) {
    if (s.mixes.some((m) => waiting(m))) startEnrich(day);
    return;
  }
  const mixes = buildOwn(day);
  dailyMixes.set({ day, mixes, status: 'ready' });
  if (mixes.length) startEnrich(day);
}

// A new day while Neevora stays open: new mixes when it comes back to the front.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && dailyMixes.get().day && dailyMixes.get().day !== today()) ensureDailyMixes();
  });
}

// Whether a mix is still waiting for its new songs (and when it'll try again).
export const mixPending = (m) => Boolean(m && !m.fresh);
export const mixRetrying = (m) => Boolean(m && !m.fresh && m.triedAt);

export const mixByNumber = (n) => dailyMixes.get().mixes.find((m) => m.n === Number(n)) || null;
