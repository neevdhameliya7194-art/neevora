// Music Journeys: a queue in phases whose feel changes as it goes (calm to
// lively, or lively to calm), sized to the time the listener picks.
// Energy comes from what's known about each song (its genre, and mood words in
// its title); nothing is claimed about effects on mood or health.
import { createStore, load, save } from '../lib/store.js';
import { LANGS, MOODS, langOf, moodsOf } from '../../core/moods.js';
import { dupKey, moodMix, prefLangs } from './recommend.js';
import { familiarity, newShare } from './familiar.js';
import { isHidden, mainArtist } from './signals.js';
import { player, playList } from './player.js';
import { toast } from './ui.js';

// Phases: share of the time, the moods to draw from, and the energy (1 calm … 5 lively).
export const JOURNEYS = [
  { id: 'stress-reset', name: 'Stress Reset', minutes: 20, color: '#1098ad', icon: 'wave', blurb: 'Ease out of a busy moment.', phases: [{ name: 'Gentle start', share: 0.3, moods: ['chill'], energy: 3 }, { name: 'Calm', share: 0.4, moods: ['sleep', 'chill'], energy: 1 }, { name: 'Feeling lighter', share: 0.3, moods: ['happy', 'chill'], energy: 3 }] },
  { id: 'morning-energy', name: 'Morning Energy', minutes: 30, color: '#e8590c', icon: 'star', blurb: 'From slow coffee to ready to go.', phases: [{ name: 'Wake up', share: 0.3, moods: ['chill', 'devotional'], energy: 2 }, { name: 'Warming up', share: 0.35, moods: ['happy'], energy: 3 }, { name: 'Ready', share: 0.35, moods: ['energetic', 'happy'], energy: 5 }] },
  { id: 'gym-build', name: 'Gym Build-Up', minutes: 45, color: '#2b8a3e', icon: 'wave', blurb: 'Warm-up, push, cool-down.', phases: [{ name: 'Warm-up', share: 0.2, moods: ['happy', 'energetic'], energy: 3 }, { name: 'Push', share: 0.6, moods: ['energetic', 'party'], energy: 5 }, { name: 'Cool-down', share: 0.2, moods: ['chill'], energy: 2 }] },
  { id: 'deep-focus', name: 'Deep Focus', minutes: 60, color: '#5f3dc4', icon: 'clock', blurb: 'Steady, mostly wordless music.', phases: [{ name: 'Settle in', share: 0.15, moods: ['chill'], energy: 2 }, { name: 'Deep work', share: 0.7, moods: ['focus'], energy: 2 }, { name: 'Wind down', share: 0.15, moods: ['chill'], energy: 2 }] },
  { id: 'romantic-evening', name: 'Romantic Evening', minutes: 45, color: '#c2255c', icon: 'heart', blurb: 'Warm, close and slow.', phases: [{ name: 'Golden hour', share: 0.35, moods: ['romantic', 'chill'], energy: 3 }, { name: 'Together', share: 0.4, moods: ['romantic'], energy: 2 }, { name: 'Late', share: 0.25, moods: ['romantic', 'sleep'], energy: 1 }] },
  { id: 'night-drive', name: 'Late-Night Drive', minutes: 45, color: '#364fc7', icon: 'moon', blurb: 'Open roads and city lights.', phases: [{ name: 'Pulling out', share: 0.3, moods: ['travel'], energy: 4 }, { name: 'Cruising', share: 0.45, moods: ['travel', 'chill'], energy: 3 }, { name: 'Almost home', share: 0.25, moods: ['chill', 'nostalgic'], energy: 2 }] },
  { id: 'sunday', name: 'Sunday Relaxation', minutes: 60, color: '#f08c00', icon: 'star', blurb: 'Nowhere to be.', phases: [{ name: 'Slow morning', share: 0.35, moods: ['chill', 'devotional'], energy: 2 }, { name: 'Easy afternoon', share: 0.4, moods: ['happy', 'nostalgic'], energy: 3 }, { name: 'Unwind', share: 0.25, moods: ['chill'], energy: 2 }] },
  { id: 'rainy-day', name: 'Rainy-Day Music', minutes: 45, color: '#0c8599', icon: 'wave', blurb: 'Windows, chai, rain.', phases: [{ name: 'First drops', share: 0.35, moods: ['chill', 'nostalgic'], energy: 2 }, { name: 'Downpour', share: 0.4, moods: ['sad', 'romantic'], energy: 2 }, { name: 'After the rain', share: 0.25, moods: ['happy', 'chill'], energy: 3 }] },
  { id: 'calm', name: 'Meditation and Calm', minutes: 20, color: '#495057', icon: 'moon', blurb: 'Quiet, spacious sound.', phases: [{ name: 'Arrive', share: 0.3, moods: ['focus', 'chill'], energy: 2 }, { name: 'Stillness', share: 0.5, moods: ['sleep', 'devotional'], energy: 1 }, { name: 'Return', share: 0.2, moods: ['chill'], energy: 2 }] },
  { id: 'weekend', name: 'Happy Weekend', minutes: 45, color: '#d6336c', icon: 'star', blurb: 'Good vibes, building up.', phases: [{ name: 'Easy start', share: 0.3, moods: ['happy'], energy: 3 }, { name: 'Good times', share: 0.4, moods: ['happy', 'party'], energy: 4 }, { name: 'Full on', share: 0.3, moods: ['party'], energy: 5 }] },
];
export const DURATIONS = [20, 30, 45, 60, 90];
export const STYLES = [
  ['', 'Any style'],
  ['bollywood', 'Bollywood'],
  ['pop', 'Pop'],
  ['lofi', 'Lo-fi'],
  ['acoustic', 'Acoustic'],
  ['instrumental', 'Instrumental'],
  ['indie', 'Indie'],
];

// How lively a mood usually is (1 … 5).
const MOOD_ENERGY = { sleep: 1, focus: 2, chill: 2, devotional: 2, sad: 2, romantic: 3, nostalgic: 3, travel: 3, happy: 4, garba: 5, party: 5, energetic: 5 };
const GENRE_ENERGY = [
  [/ambient|classical|new age|meditation|sleep|piano/i, 1],
  [/lo-?fi|jazz|acoustic|ghazal|sufi|devotional|folk|singer/i, 2],
  [/r&b|soul|bollywood|filmi|indian pop|romantic/i, 3],
  [/pop|latin|reggae|k-pop|punjabi|hip-hop|rap|rock|alternative/i, 4],
  [/dance|edm|electronic|house|techno|trap|metal|bhangra|garba/i, 5],
];
export function energyOf(t, fallback = 3) {
  const fromMood = moodsOf(t).map((m) => MOOD_ENERGY[m]).filter(Boolean);
  const g = GENRE_ENERGY.find(([re]) => re.test(t.genre || ''))?.[1];
  const all = [...fromMood, ...(g ? [g] : [])];
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : fallback;
}

/* ---------- Saved: favourites and the journey in progress ---------- */

// active: { id, name, minutes, phases: [{ name, from, to }], started, color }
// favorites: [{ id, minutes, langs, style }]
export const journeys = createStore(load('neevora.journeys', { active: null, favorites: [], last: {} }));
journeys.subscribe(() => save('neevora.journeys', journeys.get()));

export const isFavorite = (id) => journeys.get().favorites.some((f) => f.id === id);
export function toggleFavorite(id, options) {
  const favs = journeys.get().favorites;
  journeys.set({ favorites: isFavorite(id) ? favs.filter((f) => f.id !== id) : [{ id, ...options }, ...favs].slice(0, 20) });
}

/* ---------- Building ---------- */

// A journey's queue: for each phase, enough songs to fill its share of the
// time, ordered so the energy moves toward the next phase.
export async function buildJourney(def, { minutes = def.minutes, langs = [], style = '' } = {}) {
  const chosen = langs.length ? langs.slice(0, 2) : [null]; // null: the listener's music languages
  const fam = familiarity();
  const used = new Set();
  const phases = [];
  const tracks = [];
  for (let p = 0; p < def.phases.length; p++) {
    const phase = def.phases[p];
    const target = minutes * 60 * phase.share;
    const next = def.phases[p + 1];
    const asks = phase.moods.filter((m) => MOODS[m]).flatMap((m) => chosen.map((lang) => moodMix(m, { lang, extra: style })));
    const lists = await Promise.allSettled(asks);
    let pool = [];
    for (const r of lists) if (r.status === 'fulfilled') pool.push(...r.value.tracks);
    pool = pool.filter((t) => t?.id && !isHidden(t) && !used.has(dupKey(t)) && (!langs.length || !langOf(t) || langs.includes(langOf(t))));
    // Closest to the phase's energy first, a few new songs mixed in at the Discovery Dial's share.
    pool.sort((a, b) => Math.abs(energyOf(a, phase.energy) - phase.energy) - Math.abs(energyOf(b, phase.energy) - phase.energy));
    const share = newShare();
    const pick = [];
    let secs = 0;
    let newCount = 0;
    const perArtist = new Map();
    // First pass keeps new songs to the dial's share; if there aren't enough
    // familiar songs to fill the time, a second pass fills it with new ones.
    for (const capNew of [true, false]) {
      for (const t of pool) {
        const d = (t.duration || 210000) / 1000;
        if (secs >= target - 60) break; // close enough: the phase is full
        if (used.has(dupKey(t))) continue;
        if (pick.length && secs + d > target + 75) continue; // would run long: look for a shorter song
        if (/children|kids|lullab/i.test(`${t.genre} ${t.title}`)) continue; // "sleep" searches find baby music too
        const a = mainArtist(t.artist).toLowerCase();
        if ((perArtist.get(a) || 0) >= 2) continue;
        const isNew = !fam.isFamiliar(t);
        if (capNew && isNew && newCount >= Math.ceil((pick.length + 1) * share) + 1) continue;
        pick.push(t);
        used.add(dupKey(t));
        perArtist.set(a, (perArtist.get(a) || 0) + 1);
        if (isNew) newCount++;
        secs += d;
      }
    }
    // Toward the next phase: ascending if it's livelier, descending if calmer.
    if (next) pick.sort((a, b) => (next.energy >= phase.energy ? 1 : -1) * (energyOf(a, phase.energy) - energyOf(b, phase.energy)));
    phases.push({ name: phase.name, from: tracks.length, to: tracks.length + pick.length - 1 });
    tracks.push(...pick.map((t) => ({ ...t, why: [{ key: 'journey', text: `${def.name}: ${phase.name.toLowerCase()} phase`, weight: 1 }] })));
  }
  return { tracks, phases };
}

let busy = false;
export async function startJourney(def, options = {}) {
  if (busy) return false;
  busy = true;
  try {
    const minutes = options.minutes || def.minutes;
    const { tracks, phases } = await buildJourney(def, { ...options, minutes });
    if (tracks.length < 3) {
      toast("Couldn't find enough songs for this journey right now. Check your connection, or try other languages.");
      return false;
    }
    journeys.set((s) => ({ active: { id: def.id, name: def.name, color: def.color, minutes, phases, started: Date.now() }, last: { ...s.last, [def.id]: { minutes, langs: options.langs || [], style: options.style || '' } } }));
    playList(tracks, 0, 'journey:' + def.id);
    return true;
  } catch (e) {
    toast(e.message || "Couldn't start the journey");
    return false;
  } finally {
    busy = false;
  }
}

// Where the listener is in the journey now (null if the queue is something else).
export function progressOf(s = player.get(), a = journeys.get().active) {
  if (!a || s.source !== 'journey:' + a.id) return null;
  const phaseIndex = Math.max(0, a.phases.findIndex((p) => s.index >= p.from && s.index <= p.to));
  const total = s.queue.reduce((sum, t) => sum + (t.duration || 0) / 1000, 0) || a.minutes * 60;
  const done = s.queue.slice(0, Math.max(0, s.index)).reduce((sum, t) => sum + (t.duration || 0) / 1000, 0) + (s.time || 0);
  return { ...a, phaseIndex, phase: a.phases[phaseIndex], fraction: Math.min(1, done / total), minutesLeft: Math.max(0, Math.round((total - done) / 60)) };
}

export const endJourney = () => journeys.set({ active: null });
export const journeyDef = (id) => JOURNEYS.find((j) => j.id === id);
export const langNames = (langs) => (langs?.length ? langs.map((l) => LANGS[l]?.name || l).join(', ') : prefLangs().map((l) => LANGS[l]?.name || l).join(', '));
