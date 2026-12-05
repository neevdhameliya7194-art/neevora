// Smart playlists: playlists that fill themselves from a rule ("Most played",
// "Forgotten favourites", "By artist"…), worked out from the listener's own
// listening on this device (state/history.js) and liked songs. Only the rule
// is saved; the songs are worked out again whenever the playlist is opened.
import { createStore, load, save } from '../lib/store.js';
import { allSongs, DAY, playsWithin } from './history.js';
import { library } from './library.js';
import { isHidden, mainArtist } from './signals.js';

const KEY = 'neevora.smart';
// items: the playlists; gone: id -> when deleted (so a deletion syncs to other devices).
export const smart = createStore(load(KEY, { items: [], gone: {} }));
smart.subscribe(() => save(KEY, smart.get()));

const norm = (s) => String(s || '').toLowerCase().trim();
const yearOf = (t) => {
  const y = parseInt(String(t.year || '').slice(0, 4), 10);
  return y > 1900 && y < 2100 ? y : null;
};

// Each rule: its name, what it asks for (value), and how it picks songs.
export const RULES = {
  most: { label: 'Most played', icon: 'chart', ask: 'period', name: (v) => (v === '30' ? 'Most played · last 30 days' : 'Most played · all time') },
  forgotten: { label: 'Forgotten favourites', icon: 'refresh', name: () => 'Forgotten favourites' },
  liked: { label: 'Liked this month', icon: 'heart', name: () => 'Liked this month' },
  discovered: { label: 'Recently discovered', icon: 'star', name: () => 'Recently discovered' },
  artist: { label: 'By artist', icon: 'user', ask: 'artist', name: (v) => `Only ${v}` },
  year: { label: 'By year', icon: 'clock', ask: 'year', name: (v) => (String(v).endsWith('s') ? `The ${v}` : `Songs from ${v}`) },
  genre: { label: 'By genre', icon: 'music', ask: 'genre', name: (v) => `${v} picks` },
};
export const LIMITS = [25, 50, 100];

// Songs the listener has: from their history (with plays) and liked songs.
export function pool() {
  const out = new Map();
  for (const e of allSongs()) out.set(e.t.id, { t: e.t, e });
  for (const t of library.get().liked) if (!out.has(t.id)) out.set(t.id, { t, e: null });
  return [...out.values()].filter((x) => x.t?.id && !x.t.vault && !isHidden(x.t));
}

// What can be picked for "By artist / year / genre" (most played first).
export function choices(kind) {
  const counts = new Map();
  for (const { t, e } of pool()) {
    const w = (e?.n || 0) + 1;
    let k = null;
    if (kind === 'artist') k = mainArtist(t.artist);
    else if (kind === 'genre') k = t.genre || null;
    else if (kind === 'year') k = yearOf(t);
    if (k) counts.set(k, (counts.get(k) || 0) + w);
  }
  if (kind === 'year') {
    const years = [...counts.keys()].sort((a, b) => b - a);
    const decades = [...new Set(years.map((y) => `${Math.floor(y / 10) * 10}s`))];
    return [...decades, ...years.map(String)];
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 80);
}

// The rule's songs, best first.
// all: the songs to pick from (pool()); pass it in when working out several playlists at once.
export function smartTracks(item, now = Date.now(), all = pool()) {
  const limit = LIMITS.includes(item.limit) ? item.limit : 50;
  const by = (fn) => all.map((x) => ({ ...x, s: fn(x) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  let list = [];
  switch (item.rule) {
    case 'most':
      list = by(({ e }) => (!e ? 0 : item.value === '30' ? playsWithin(e, now - 30 * DAY, now + 1) : e.n));
      break;
    case 'forgotten':
      list = by(({ e }) => (e && e.n >= 2 && now - e.last > 30 * DAY ? e.n : 0));
      break;
    case 'liked': {
      const d = new Date(now);
      const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      list = library
        .get()
        .liked.filter((t) => t.likedAt >= from && !t.vault && !isHidden(t))
        .map((t) => ({ t }));
      break;
    }
    case 'discovered':
      list = by(({ e }) => (e && now - e.first <= 30 * DAY ? e.first : 0));
      break;
    case 'artist': {
      const want = norm(item.value);
      list = by(({ t, e }) => (norm(t.artist).split(/,|&| x | feat\.?/i).some((a) => a.trim() === want) ? (e?.n || 0) + 1 : 0));
      break;
    }
    case 'year': {
      const v = String(item.value || '');
      const dec = /^(\d{4})s$/.exec(v);
      list = by(({ t, e }) => {
        const y = yearOf(t);
        const ok = dec ? y >= +dec[1] && y < +dec[1] + 10 : y === +v;
        return ok ? (e?.n || 0) + 1 : 0;
      });
      break;
    }
    case 'genre':
      list = by(({ t, e }) => (norm(t.genre) === norm(item.value) ? (e?.n || 0) + 1 : 0));
      break;
    default:
      list = [];
  }
  return list.slice(0, limit).map((x) => x.t);
}

export function ruleText(item) {
  const r = RULES[item.rule];
  if (!r) return '';
  return r.name(item.value);
}

export function createSmart({ rule, value = null, name = '', limit = 50 }) {
  if (!RULES[rule]) throw new Error('Pick a rule');
  if (RULES[rule].ask && RULES[rule].ask !== 'period' && !value) throw new Error('Pick one from the list');
  const id = 's' + Date.now().toString(36);
  const item = { id, rule, value: value || (rule === 'most' ? 'all' : null), limit, created: Date.now(), updated: Date.now() };
  item.name = (name || '').trim().slice(0, 80) || ruleText(item);
  smart.set((s) => ({ items: [...s.items, item] }));
  return id;
}

export function updateSmart(id, patch) {
  smart.set((s) => ({
    items: s.items.map((x) => {
      if (x.id !== id) return x;
      const next = { ...x, ...patch, updated: Date.now() };
      // Still called after its rule (not a name the listener typed): follow the new rule.
      if (!patch.name && x.name === ruleText(x)) next.name = ruleText(next);
      return next;
    }),
  }));
}

export const deleteSmart = (id) => smart.set((s) => ({ items: s.items.filter((x) => x.id !== id), gone: { ...(s.gone || {}), [id]: Date.now() } }));
