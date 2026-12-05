// Neevora's recommendations, worked out on this device with plain rules
// (no AI service, nothing paid): mood words in English, Hindi and Gujarati,
// song genres and languages, and what this listener likes, plays and skips.
//
//   moodMix(mood, { lang, extra })  a mix for a mood ("sad", "garba" ...)
//   regionalMix(lang)               popular music in a language
//   focusMusic(kind)                background-friendly music for Focus mode
//   forYouMoods()                   moods to suggest right now
import { api } from '../lib/api.js';
import { LANGS, MOODS, langOf, moodsOf, normText } from '../../core/moods.js';
import { settings } from './settings.js';
import { library } from './library.js';
import { artistPref, artistSkipsOf, artistWeight, genrePref, heardWithin, isHidden, mainArtist, songSkips, tasteWeights } from './signals.js';
import { dialValue, familiarity } from './familiar.js';

// The word that goes with an artist's name in a search ("arijit singh" + "sad").
const TERM = { happy: 'happy', sad: 'sad', romantic: 'romantic', party: 'party', garba: 'garba', chill: 'lofi', energetic: 'workout', focus: 'instrumental', sleep: 'sleep', devotional: 'bhajan', nostalgic: 'old', travel: 'road trip' };

export const LANG_IDS = Object.keys(LANGS);
const defaultLangs = (country) => (country === 'in' ? ['hindi', 'english'] : ['english']);
export const prefLangs = () => {
  const l = settings.get().langs;
  return Array.isArray(l) && l.length ? l.filter((x) => LANGS[x]) : defaultLangs(settings.get().country);
};

/* ---------- Gathering songs ---------- */

const memo = new Map();
function remember(key, ttl, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.p;
  const p = fn();
  memo.set(key, { t: Date.now(), p });
  p.catch(() => memo.delete(key));
  if (memo.size > 60) memo.delete(memo.keys().next().value);
  return p;
}
const MIN = 60 * 1000;
export const searchSongs = (q) => remember('s:' + q, 30 * MIN, () => api.search(q).then((r) => r.songs || []));
export const audiusSongs = (a) => remember(`a:${a.query}:${a.genre || ''}:${a.mood || ''}`, 30 * MIN, () => api.audiusMood({ q: a.query, genre: a.genre, mood: a.mood }).then((r) => r.tracks || []));

// Each source: { load: () => Promise<tracks>, weight }
export async function gather(sources) {
  const lists = await Promise.allSettled(sources.map((s) => s.load()));
  const found = new Map();
  let ok = 0;
  lists.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    ok++;
    const list = r.value;
    list.forEach((t, rank) => {
      if (!t?.id) return;
      const base = sources[i].weight * (1 - (rank / Math.max(list.length, 1)) * 0.6);
      const had = found.get(t.id);
      if (had) had.base += base * 0.5; // found by more than one search: a better fit
      else found.set(t.id, { t, base });
    });
  });
  if (!ok && sources.length) throw new Error("Couldn't load music right now. Check your internet connection.");
  return found;
}

/* ---------- Ranking ---------- */

const credited = (s) =>
  String(s || '')
    .split(/,|&| x | feat\.?| ft\.? /i)
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
export const dupKey = (t) => normText(String(t.title || '').replace(/\(.*?\)|\[.*?\]|- from .*$/gi, '')) + '|' + mainArtist(t.artist).toLowerCase();

function rank(found, { lang = null, limit = 40 } = {}) {
  const s = settings.get();
  const liked = library.get().liked;
  const likedIds = new Set(liked.map((t) => t.id));
  const taste = tasteWeights(liked);
  // Discovery Dial: below the middle, songs they know rise; above it, new ones do.
  const fam = familiarity();
  const lean = (dialValue() - 50) / 50; // -1 … 1
  const scored = [];
  const seen = new Set();
  for (const { t, base } of found.values()) {
    if (isHidden(t)) continue;
    if (t.explicit && s.noExplicit) continue;
    if (s.neverRepeat && heardWithin(t.id, s.neverRepeatDays || 30)) continue;
    const k = dupKey(t);
    if (seen.has(k)) continue;
    seen.add(k);
    let score = base;
    score += artistWeight(taste, t.artist) * 1.2; // artists they play and like
    score += (taste.genres.get(t.genre) || 0) * 1.0; // genres they play
    if (likedIds.has(t.id)) score += 0.5;
    score -= Math.min(3, artistSkipsOf(t.artist) * 0.6); // artists they keep skipping
    score -= Math.min(4, songSkips(t.id) * 2); // songs they skipped
    if (heardWithin(t.id, 2)) score -= 0.4; // heard in the last two days: some variety
    score += artistPref(t.artist) * 0.5 + genrePref(t.genre) * 0.3; // "More / Less like this"
    score += (fam.isFamiliar(t) ? -0.6 : 0.6) * lean;
    if (lang) {
      const l = langOf(t);
      if (l === lang) score += 0.5;
      else if (l && l !== lang) score -= 0.8;
    }
    scored.push({ t, score });
  }
  scored.sort((a, b) => b.score - a.score);

  // Variety: any one artist (counting everyone credited, e.g. "Pritam & Arijit
  // Singh") in at most 3 of the first 20 songs and 5 of the whole mix.
  const out = [];
  const per = new Map();
  const later = [];
  for (const x of scored) {
    const names = credited(x.t.artist);
    const most = Math.max(0, ...names.map((a) => per.get(a) || 0));
    if (most >= (out.length < 20 ? 3 : 5)) {
      later.push(x.t);
      continue;
    }
    for (const a of names) per.set(a, (per.get(a) || 0) + 1);
    out.push(x.t);
    if (out.length >= limit) break;
  }
  while (out.length < Math.min(limit, 20) && later.length) out.push(later.shift());
  return out;
}

/* ---------- Mixes ---------- */

// The listener's own liked and recent songs that fit a mood.
function ownSongs(mood, lang) {
  const { liked, recent } = library.get();
  const out = [];
  for (const t of [...liked, ...recent]) {
    if (!t?.id || t.id.startsWith('up:') || t.id.startsWith('loc:')) continue;
    if (!moodsOf(t).includes(mood)) continue;
    if (lang && langOf(t) && langOf(t) !== lang) continue;
    out.push(t);
  }
  return out.slice(0, 15);
}

export function moodMix(moodId, { lang = null, extra = '' } = {}) {
  const m = MOODS[moodId];
  if (!m) return Promise.reject(new Error('Unknown mood'));
  const langs = lang ? [lang] : m.lang ? [m.lang] : m.instrumental ? [] : prefLangs().slice(0, 3);
  const sources = [];
  const term = TERM[moodId] || m.name;
  if (extra) {
    sources.push({ load: () => searchSongs(`${extra} ${term}`), weight: 1.3 });
    if (langs[0] && langs[0] !== 'english') sources.push({ load: () => searchSongs(`${extra} ${langs[0]} ${term}`), weight: 0.8 });
  }
  if (!langs.length) for (const q of (m.search.any || []).slice(0, 3)) sources.push({ load: () => searchSongs(q), weight: 1 });
  langs.forEach((l, i) => {
    const qs = m.search[l] || (LANGS[l] ? [`${l} ${term}`] : m.search.any || []);
    qs.slice(0, i === 0 ? 2 : 1).forEach((q, j) => sources.push({ load: () => searchSongs(q), weight: (i === 0 ? 1 : 0.85) - j * 0.15 }));
  });
  // Free full songs from Audius (they keep playing with the screen off): for
  // instrumental moods, and when the listener's music includes English.
  if (m.audius && !extra && (m.instrumental || !langs.length || langs.includes('english'))) {
    sources.push({ load: () => audiusSongs(m.audius), weight: m.instrumental ? 1.1 : 0.7 });
  }
  const own = ownSongs(moodId, lang);
  if (own.length) sources.push({ load: () => Promise.resolve(own), weight: 0.8 });

  const lname = lang ? LANGS[lang]?.name : null;
  return gather(sources).then((found) => ({
    title: (extra ? `${titleCase(extra)} · ` : '') + m.name + (lname && !m.lang ? ` · ${lname}` : ''),
    description: extra ? `${m.name} songs with ${titleCase(extra)}` : `${m.name} music for you${langs.length ? ' in ' + langs.map((x) => LANGS[x].name).join(', ') : ''}, picked from what you like and skip`,
    color: m.color,
    tracks: rank(found, { lang }),
  }));
}

export function regionalMix(lang) {
  const l = LANGS[lang];
  if (!l) return Promise.reject(new Error('Unknown language'));
  const sources = l.search.slice(0, 3).map((q, i) => ({ load: () => searchSongs(q), weight: 1 - i * 0.15 }));
  return gather(sources).then((found) => ({
    title: `${l.name} mix`,
    description: `Popular ${l.name} music${l.native !== l.name ? ` · ${l.native}` : ''}, ranked for you`,
    color: '#0c8599',
    tracks: rank(found, { lang }),
  }));
}

// Focus mode: free full songs from Audius, so they keep going with the screen off.
export const FOCUS_KINDS = {
  lofi: { name: 'Lo-fi beats', audius: { query: 'focus', genre: 'Lo-Fi' }, search: 'lofi focus' },
  ambient: { name: 'Ambient', audius: { query: 'ambient', genre: 'Ambient' }, search: 'ambient study' },
  piano: { name: 'Piano', audius: { query: 'piano', mood: 'Peaceful' }, search: 'piano focus' },
  nature: { name: 'Rain & nature', audius: { query: 'rain', genre: 'Ambient' }, search: 'rain sounds' },
};
export function focusMusic(kind = 'lofi') {
  const k = FOCUS_KINDS[kind] || FOCUS_KINDS.lofi;
  return gather([{ load: () => audiusSongs(k.audius), weight: 1.2 }]).then((found) => {
    const free = rank(found, { limit: 30 });
    if (free.length >= 5) return free;
    // Not enough free songs: catalog songs too (these play from YouTube, on screen only).
    return gather([{ load: () => searchSongs(k.search), weight: 1 }]).then((more) => [...free, ...rank(more, { limit: 30 })]);
  });
}

// Moods to suggest now: the time of day, then the listener's favourites.
const BY_HOUR = [
  [5, ['devotional', 'happy', 'energetic', 'focus']],
  [12, ['focus', 'happy', 'energetic', 'travel']],
  [17, ['chill', 'romantic', 'party', 'travel']],
  [22, ['sleep', 'romantic', 'sad', 'chill']],
];
export function forYouMoods(hour = new Date().getHours()) {
  let first = BY_HOUR[3][1];
  for (const [h, list] of BY_HOUR) if (hour >= h) first = list;
  if (hour < 5) first = BY_HOUR[3][1];
  const counts = new Map();
  for (const t of library.get().recent.slice(0, 40)) for (const m of moodsOf(t)) counts.set(m, (counts.get(m) || 0) + 1);
  const favourite = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m).slice(0, 2);
  const order = [...new Set([...first, ...favourite, ...Object.keys(MOODS)])];
  // Garba is for Gujarati listeners (or during Navratri, when it's asked for).
  return order.filter((m) => m !== 'garba' || prefLangs().includes('gujarati'));
}

// Autoplay after the queue ends: drop hidden, skipped and (Never Repeat) heard songs.
export function freshForAutoplay(tracks) {
  const found = new Map(tracks.map((t, i) => [t.id, { t, base: 1 - i / Math.max(tracks.length, 1) }]));
  return rank(found, { limit: 25 });
}

const titleCase = (s) => String(s).replace(/\b\p{L}/gu, (c) => c.toUpperCase());
