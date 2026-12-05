// Neevora Flow: one tap, a queue made for this listener right now.
// Worked out on this device with plain, inspectable rules (no AI service):
// each song gets a score from real signals, and each signal that counted
// becomes a reason the listener can see ("Why this song?").
//
// Signals: liked songs, favourite artists and genres, recent listening, skips,
// hidden songs and artists, "More / Less like this", the time of day (the
// listener's own choice of mood per time, or off), a picked mood, music
// languages, recent discoveries, Never Repeat, and the Discovery Dial.
import { createStore, load, save } from '../lib/store.js';
import { api } from '../lib/api.js';
import { LANGS, MOODS, langOf, moodsOf } from '../../core/moods.js';
import { settings } from './settings.js';
import { library } from './library.js';
import { allSongs, DAY } from './history.js';
import { artistPref, artistSkipsOf, genrePref, heardWithin, isHidden, mainArtist, songSkips } from './signals.js';
import { audiusSongs, dupKey, gather, prefLangs, searchSongs } from './recommend.js';
import { dialValue, familiarity, newShare } from './familiar.js';
import { knownOnAudius } from './match.js';
import { player, playList, queueHooks } from './player.js';
import { toast } from './ui.js';

/* ---------- Time of day (the listener's own choice) ---------- */

export const SLOTS = [
  { id: 'morning', name: 'Morning', from: 5, to: 12 },
  { id: 'afternoon', name: 'Afternoon', from: 12, to: 17 },
  { id: 'evening', name: 'Evening', from: 17, to: 22 },
  { id: 'night', name: 'Late night', from: 22, to: 29 },
];
// Starting suggestions only; Settings → Recommendations changes them or turns them off.
export const DEFAULT_SLOT_MOODS = { morning: 'energetic', afternoon: 'focus', evening: 'chill', night: 'sleep' };
export function slotNow(hour = new Date().getHours()) {
  const h = hour < 5 ? hour + 24 : hour;
  return SLOTS.find((s) => h >= s.from && h < s.to) || SLOTS[3];
}
export function timeMood() {
  const s = settings.get();
  if (s.flowTime === false) return null;
  const slot = slotNow();
  const mood = { ...DEFAULT_SLOT_MOODS, ...(s.flowSlots || {}) }[slot.id];
  return MOODS[mood] ? { slot, mood } : null;
}

/* ---------- Flow state (kept between visits) ---------- */

// mood: a mood picked for this Flow (null = time of day / none)
export const flow = createStore(load('neevora.flow', { mood: null, made: 0 }));
flow.subscribe(() => save('neevora.flow', flow.get()));

/* ---------- Scoring ---------- */

const R = {
  liked: 'You liked this song',
  often: (n) => `You've played this ${n} times`,
  artist: (a) => `Because you often listen to ${a}`,
  genre: (g) => `Recommended from ${g}, a genre you play a lot`,
  mood: (m) => `Matches your selected ${m.toLowerCase()} mood`,
  time: (slot, m) => `Fits your ${slot.toLowerCase()} pick: ${m.toLowerCase()}`,
  lang: (l) => `In ${l}, one of your music languages`,
  discovery: 'A new artist matching your Discovery Dial setting',
  newSong: (a) => `A song you haven't heard yet by ${a}, an artist you play`,
  recent: 'A recent discovery of yours',
  moreLike: (a) => `You asked for more like ${a}`,
  background: 'Plays with the screen off (the artist streams it on Audius)',
};

// -> { t, score, familiar, newArtist, why: [{ key, text, weight }] } or null (left out)
function scoreTrack(t, ctx) {
  if (!t?.id || isHidden(t)) return null;
  const s = settings.get();
  if (t.explicit && s.noExplicit) return null;
  if (s.neverRepeat && heardWithin(t.id, s.neverRepeatDays || 30)) return null;
  const skips = songSkips(t.id);
  if (skips >= 2) return null; // skipped again and again: leave it out
  const why = [];
  const add = (key, weight, text) => {
    if (weight > 0.05 && text) why.push({ key, text, weight });
    return weight;
  };
  const familiar = ctx.fam.isFamiliar(t);
  const known = ctx.fam.artistKnown(t.artist);
  const a = mainArtist(t.artist);
  const aKey = a.toLowerCase();
  let score = t._base || 0;

  if (ctx.fam.likedIds.has(t.id)) score += add('liked', 1, R.liked);
  const h = ctx.hist.get(t.id);
  if (h && h.n >= 3) score += add('often', Math.min(1, Math.log2(h.n) / 4), R.often(h.n));
  score += add('artist', (ctx.fam.taste.artists.get(aKey) || 0) * 1.2, R.artist(a));
  if (t.genre) score += add('genre', (ctx.fam.taste.genres.get(t.genre) || 0) * 1.5, R.genre(t.genre));
  const pa = artistPref(t.artist);
  if (pa > 0) score += add('moreLike', pa * 0.5, R.moreLike(a));
  else score += pa * 0.6;
  score += genrePref(t.genre) * 0.3;

  const moods = moodsOf(t);
  if (ctx.mood && moods.includes(ctx.mood)) score += add(ctx.picked ? 'mood' : 'time', 0.8, ctx.picked ? R.mood(MOODS[ctx.mood].name) : R.time(ctx.slot?.name || 'time', MOODS[ctx.mood].name));
  const l = langOf(t);
  if (l && ctx.langs.includes(l)) score += add('lang', 0.3, R.lang(LANGS[l]?.name || l));
  else if (l && ctx.langs.length && !ctx.langs.includes(l)) score -= 0.8;

  if (h && Date.now() - h.first < 14 * DAY) score += add('recent', 0.4, R.recent);
  if (heardWithin(t.id, 1)) score -= 1.2; // heard today: not again so soon
  else if (heardWithin(t.id, 3)) score -= 0.5;
  score -= Math.min(3, artistSkipsOf(t.artist) * 0.6);
  score -= skips * 1.5;

  // Songs that keep playing with the screen off come first when it's close.
  if (t.audius || t.id.startsWith('aud:') || knownOnAudius(t)) score += add('background', 0.35, R.background);

  if (!familiar) {
    if (known) why.push({ key: 'newSong', text: R.newSong(a), weight: 0.5 });
    else {
      why.push({ key: 'discovery', text: R.discovery, weight: 0.5 });
      score += (ctx.dial / 100) * 0.8; // Adventure: new artists rise
    }
  }
  why.sort((x, y) => y.weight - x.weight);
  return { t, score, familiar, newArtist: !familiar && !known, why: why.slice(0, 3) };
}

/* ---------- Candidates ---------- */

function familiarPool() {
  const { liked } = library.get();
  const out = new Map();
  for (const e of allSongs()) out.set(e.t.id, { ...e.t, _base: 0.2 });
  for (const t of liked) if (t?.id) out.set(t.id, { ...t, _base: 0.4 });
  return [...out.values()];
}

async function newPool(ctx) {
  const langs = ctx.langs;
  const sources = [];
  // New songs by the artists they play most.
  const top = [...ctx.fam.taste.artists.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  top.forEach(([name], i) => sources.push({ load: () => searchSongs(name), weight: 0.9 - i * 0.1 }));
  // The mood of the moment, in their languages.
  const m = ctx.mood ? MOODS[ctx.mood] : null;
  if (m) {
    const ls = m.lang ? [m.lang] : langs.slice(0, 2);
    ls.forEach((l, i) => (m.search[l] || m.search.any || []).slice(0, 1).forEach((q) => sources.push({ load: () => searchSongs(q), weight: 1 - i * 0.15 })));
    if (m.audius) sources.push({ load: () => audiusSongs(m.audius), weight: 0.8 });
  } else {
    langs.slice(0, 2).forEach((l, i) => (LANGS[l]?.search || []).slice(0, 1).forEach((q) => sources.push({ load: () => searchSongs(q), weight: 0.9 - i * 0.1 })));
  }
  // Their favourite genre, more widely.
  const genre = [...ctx.fam.taste.genres.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (genre) sources.push({ load: () => searchSongs(genre), weight: 0.6 });
  // New listeners (little history yet): what's popular in their region is a
  // better start than generic mood searches.
  if (ctx.fam.taste.artists.size < 5) sources.push({ load: () => api.charts().then((r) => r.songs || []), weight: 1.1 });
  // Adventure: more from outside their usual circle.
  if (ctx.dial > 60) sources.push({ load: () => audiusSongs({ query: m ? m.audius?.query || m.name : 'new music' }), weight: 0.6 });
  if (!sources.length) sources.push({ load: () => searchSongs('top hits'), weight: 1 });
  const found = await gather(sources).catch(() => new Map());
  return [...found.values()].map(({ t, base }) => ({ ...t, _base: base * 0.6 }));
}

/* ---------- Building the queue ---------- */

// Mixes familiar and new songs at the dial's share, spreads artists out, and
// keeps the count honest (if there aren't enough new songs, familiar fill in).
export function blend(scored, { limit = 30, share = newShare(), exclude = new Set() } = {}) {
  const fam = [];
  const fresh = [];
  const seen = new Set();
  for (const x of scored.sort((a, b) => b.score - a.score)) {
    const k = dupKey(x.t);
    if (seen.has(k) || exclude.has(x.t.id)) continue;
    seen.add(k);
    (x.familiar ? fam : fresh).push(x);
  }
  const wantNew = Math.round(limit * share);
  const pick = [...fresh.slice(0, wantNew), ...fam.slice(0, limit - Math.min(wantNew, fresh.length))];
  if (pick.length < limit) pick.push(...fresh.slice(wantNew, wantNew + (limit - pick.length)));
  // Spread: new songs evenly among familiar ones, and no artist twice in a row.
  const f = pick.filter((x) => x.familiar);
  const n = pick.filter((x) => !x.familiar);
  const mixed = [];
  const every = n.length ? (f.length + n.length) / n.length : Infinity;
  let ni = 0;
  for (let i = 0; mixed.length < pick.length; i++) {
    if (ni < n.length && (i + 1) >= (ni + 1) * every - 0.0001) mixed.push(n[ni++]);
    else if (f.length) mixed.push(f.shift());
    else mixed.push(n[ni++]);
  }
  const out = [];
  const rest = mixed.slice();
  while (rest.length) {
    const last = out.length ? mainArtist(out[out.length - 1].t.artist).toLowerCase() : null;
    const i = rest.findIndex((x) => mainArtist(x.t.artist).toLowerCase() !== last);
    out.push(rest.splice(i < 0 ? 0 : i, 1)[0]);
  }
  return out.map((x) => ({ ...x.t, _base: undefined, why: x.why, fresh: !x.familiar || undefined }));
}

function context(moodOverride) {
  const picked = moodOverride !== undefined ? moodOverride : flow.get().mood;
  const tm = timeMood();
  return {
    fam: familiarity(),
    hist: new Map(allSongs().map((e) => [e.t.id, e])),
    langs: prefLangs(),
    dial: dialValue(),
    mood: picked || tm?.mood || null,
    picked: Boolean(picked),
    slot: tm?.slot || null,
  };
}

export async function makeFlow({ mood, limit = 30, exclude = new Set() } = {}) {
  const ctx = context(mood);
  const pool = [...familiarPool(), ...(await newPool(ctx))];
  const scored = [];
  const ids = new Set();
  for (const t of pool) {
    if (ids.has(t.id)) continue;
    ids.add(t.id);
    const x = scoreTrack(t, ctx);
    if (x) scored.push(x);
  }
  return blend(scored, { limit, share: newShare(ctx.dial), exclude });
}

// For tests and the Discovery Dial preview: how many of a queue are new.
export const shareOfNew = (tracks) => (tracks.length ? tracks.filter((t) => t.fresh).length / tracks.length : 0);

let busy = false;
export async function playFlow({ mood } = {}) {
  if (busy) return;
  busy = true;
  try {
    if (mood !== undefined) flow.set({ mood });
    const tracks = await makeFlow({ mood });
    if (!tracks.length) {
      toast("Couldn't make your Flow right now. Check your connection and try again.");
      return false;
    }
    flow.set({ made: Date.now() });
    playList(tracks, 0, 'flow');
    return true;
  } catch (e) {
    toast(e.message || "Couldn't make your Flow");
    return false;
  } finally {
    busy = false;
  }
}

// Flow never runs dry: when a few songs are left, more are added (same rules,
// nothing already in the queue).
let extending = false;
queueHooks.extend.flow = async () => {
  if (extending) return;
  extending = true;
  try {
    const have = new Set(player.get().queue.map((t) => t.id));
    const more = await makeFlow({ limit: 15, exclude: have });
    if (more.length) player.set((s) => (s.source === 'flow' ? { queue: [...s.queue, ...more], original: s.original ? [...s.original, ...more] : null } : {}));
  } catch {
    /* offline: try again on the next song */
  } finally {
    extending = false;
  }
};
