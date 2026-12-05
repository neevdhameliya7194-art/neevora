// Stats & streaks: from the listener's own history on this device
// (state/history.js). Nothing is made up: no plays, no stats.
import { allSongs } from './history.js';

const DAY = 86400000;
const songMs = (t) => Math.min(t?.duration || 210000, 360000);
const dayStart = (t) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

// Every play, as [time, track] (the last 40 per song are kept: plenty for days and weeks).
function plays() {
  const out = [];
  for (const e of allSongs()) for (const at of e.times) out.push([at, e.t]);
  return out.sort((a, b) => a[0] - b[0]);
}

export function streaks(list = plays()) {
  const days = new Set(list.map(([at]) => dayStart(at)));
  const today = dayStart(Date.now());
  // The current streak counts today, or ends yesterday if nothing's played yet today.
  let current = 0;
  let d = days.has(today) ? today : dayStart(today - DAY / 2);
  while (days.has(d)) {
    current++;
    d = dayStart(d - DAY / 2);
  }
  let best = 0;
  let run = 0;
  let prev = null;
  for (const day of [...days].sort((a, b) => a - b)) {
    run = prev != null && dayStart(prev + DAY * 1.5) === day ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }
  return { current, best, playedToday: days.has(today), days: days.size };
}

export function makeStats(now = Date.now()) {
  const list = plays();
  const today = dayStart(now);
  // The last 7 days, oldest first.
  const week = Array.from({ length: 7 }, (_, i) => {
    const from = dayStart(today - (6 - i) * DAY + DAY / 2);
    return { from, label: new Date(from).toLocaleDateString('en-IN', { weekday: 'short' }), minutes: 0, plays: 0 };
  });
  const weekFrom = week[0].from;
  const songs = new Map();
  const artists = new Map();
  const hours = new Array(24).fill(0);
  const dayMs = new Map();
  for (const [at, t] of list) {
    hours[new Date(at).getHours()]++;
    const ds = dayStart(at);
    dayMs.set(ds, (dayMs.get(ds) || 0) + songMs(t));
    if (at < weekFrom) continue;
    const slot = week.find((w, i) => at >= w.from && (i === 6 || at < week[i + 1].from));
    if (slot) {
      slot.plays++;
      slot.minutes += songMs(t) / 60000;
    }
    const s = songs.get(t.id) || { track: t, plays: 0 };
    s.plays++;
    songs.set(t.id, s);
    const name = String(t.artist || '').split(/,|&| x | feat\.?/i)[0].trim();
    if (name) {
      const a = artists.get(name) || { artist: name, plays: 0, art: t.artwork, tracks: [] };
      a.plays++;
      if (a.tracks.length < 30 && !a.tracks.some((x) => x.id === t.id)) a.tracks.push(t);
      artists.set(name, a);
    }
  }
  for (const w of week) w.minutes = Math.round(w.minutes);
  const total = allSongs().reduce((s, e) => s + e.n, 0);
  return {
    total,
    today: week[6].minutes,
    week,
    weekMinutes: week.reduce((s, w) => s + w.minutes, 0),
    topSongs: [...songs.values()].sort((a, b) => b.plays - a.plays).slice(0, 5),
    topArtists: [...artists.values()].sort((a, b) => b.plays - a.plays).slice(0, 5),
    streak: streaks(list),
    badges: badges(list, hours, dayMs, total),
  };
}

// Badges: earned from real listening, each with how close you are.
function badges(list, hours, dayMs, total) {
  const allArtists = new Map();
  const genres = new Set();
  for (const e of allSongs()) {
    const name = String(e.t.artist || '').split(/,|&| x | feat\.?/i)[0].trim();
    if (name) allArtists.set(name, (allArtists.get(name) || 0) + e.n);
    if (e.t.genre) genres.add(e.t.genre);
  }
  const { best } = streaks(list);
  const night = hours.slice(0, 5).reduce((a, b) => a + b, 0);
  const morning = hours.slice(5, 9).reduce((a, b) => a + b, 0);
  const longestDay = Math.max(0, ...dayMs.values()) / 60000;
  const superfan = Math.max(0, ...allArtists.values());
  const B = (id, icon, name, about, have, need) => ({ id, icon, name, about, have: Math.min(have, need), need, earned: have >= need });
  return [
    B('first', 'play', 'First song', 'Play your first song', total, 1),
    B('p100', 'music', 'Hundred club', 'Play 100 songs', total, 100),
    B('p1000', 'star', 'Thousand club', 'Play 1,000 songs', total, 1000),
    B('s7', 'wave', 'On a roll', 'Listen 7 days in a row', best, 7),
    B('s30', 'wave', 'Unstoppable', 'Listen 30 days in a row', best, 30),
    B('owl', 'moon', 'Night owl', '20 songs between midnight and 5 am', night, 20),
    B('bird', 'clock', 'Early bird', '20 songs between 5 and 9 am', morning, 20),
    B('explorer', 'search', 'Explorer', 'Hear 50 different artists', allArtists.size, 50),
    B('genres', 'chart', 'Genre hopper', 'Songs from 6 different genres', genres.size, 6),
    B('superfan', 'heart', 'Superfan', '50 plays of one artist', superfan, 50),
    B('marathon', 'clock', 'Marathon', '3 hours of music in one day', Math.round(longestDay), 180),
  ];
}
