// Your music recap: a month or a year of your own listening on this device
// (state/history.js). Nothing is made up: with no plays there's no recap.
import { allSongs, playsWithin } from './history.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PART = [
  [5, 12, 'morning'],
  [12, 17, 'afternoon'],
  [17, 21, 'evening'],
  [21, 29, 'night'],
];

// Neevora Wrapped: the year's story. From 1 December it's "your year so far";
// in January it's last year, complete.
export function wrappedYear(now = new Date()) {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

// The periods offered: this month, last month, this year (and Wrapped).
export function periods(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const out = [
    { id: 'month', label: 'This month', title: MONTHS[m], from: new Date(y, m, 1).getTime(), to: new Date(y, m + 1, 1).getTime() },
    { id: 'last', label: 'Last month', title: MONTHS[(m + 11) % 12], from: new Date(y, m - 1, 1).getTime(), to: new Date(y, m, 1).getTime() },
    { id: 'year', label: String(y), title: String(y), year: y, from: new Date(y, 0, 1).getTime(), to: new Date(y + 1, 0, 1).getTime() },
  ];
  const wy = wrappedYear(now);
  if (wy !== y) out.push({ id: 'wrapped', label: wy + ' Wrapped', title: String(wy), year: wy, from: new Date(wy, 0, 1).getTime(), to: new Date(wy + 1, 0, 1).getTime() });
  else if (wrappedSeason(now)) out[2] = { ...out[2], id: 'wrapped', label: y + ' Wrapped', alias: 'year' };
  // Out of season the year is an ordinary recap; old "wrapped" links still open it.
  else out[2] = { ...out[2], alias: 'wrapped', year: undefined };
  return out;
}

// The Wrapped pop-up is shown once a season (December, then January).
const SEEN_KEY = 'neevora.wrappedShown';
export const wrappedKey = (now = new Date()) => (now.getMonth() === 0 ? 'year-' : 'dec-') + wrappedYear(now);
export function wrappedSeen(now = new Date()) {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]').includes(wrappedKey(now));
  } catch {
    return false;
  }
}
export function markWrappedSeen(now = new Date()) {
  if (!wrappedSeason(now)) return;
  try {
    const seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
    if (!seen.includes(wrappedKey(now))) localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, wrappedKey(now)].slice(-6)));
  } catch {
    /* private mode: it may show again, that's fine */
  }
}

// Wrapped season: all of December, and January for last year.
export function wrappedSeason(now = new Date()) {
  return now.getMonth() === 11 || now.getMonth() === 0;
}

// A listening personality, from the year's numbers (one, the strongest fit).
export function personality(r) {
  const topShare = r.top[0] ? r.top[0].plays / Math.max(1, r.plays) : 0;
  const freshShare = r.fresh / Math.max(1, r.songs);
  const options = [
    { id: 'owl', name: 'The Night Owl', about: 'The world sleeps; your playlist doesn’t. Most of your music happens after dark.', score: r.when === 'night' ? 0.8 : 0 },
    { id: 'sunrise', name: 'The Early Riser', about: 'You start the day with a soundtrack. Mornings are your music time.', score: r.when === 'morning' ? 0.75 : 0 },
    { id: 'loyal', name: 'The Loyalist', about: 'When you love a song, you really love it. You came back to your favourites again and again.', score: topShare * 4 },
    { id: 'explorer', name: 'The Explorer', about: 'Always hunting for the next great song. Most of what you heard was new to you.', score: freshShare * 0.75 * Math.min(1, r.songs / 150) },
    { id: 'devotee', name: 'The Devotee', about: 'One artist owned your year, and you were there for every song.', score: r.artists[0] ? (r.artists[0].plays / Math.max(1, r.plays)) * 2.2 : 0 },
    { id: 'daily', name: 'The Everyday Listener', about: 'Music isn’t a sometimes thing for you. It was there almost every day.', score: r.streak >= 14 ? 0.85 : r.days > 120 ? 0.7 : 0 },
    { id: 'mixer', name: 'The Mood Mixer', about: 'Genres, languages, moods: you hopped between them all.', score: r.artistCount > 40 ? 0.6 : 0.3 },
  ];
  return options.sort((a, b) => b.score - a.score)[0];
}

export function makeRecap({ from, to }) {
  const songs = [];
  const artists = new Map();
  const genres = new Map();
  const hours = new Array(24).fill(0);
  const days = new Set();
  // Month by month (for a year): minutes and that month's top song.
  const months = Array.from({ length: 12 }, () => ({ plays: 0, ms: 0, top: null }));
  const year = new Date(from).getFullYear();
  const isYear = to - from > 300 * 86400000;
  let plays = 0;
  let ms = 0;
  let fresh = 0;
  // For the story: the first song of the period, the biggest day, and the song
  // played most times in a single day ("on repeat").
  let first = null;
  const perDay = new Map(); // day -> { plays, ms }
  let repeat = null;
  for (const e of allSongs()) {
    const n = playsWithin(e, from, to);
    if (!n) continue;
    plays += n;
    // A play counts for the song's length, at most 6 minutes (long mixes and videos).
    ms += n * Math.min(e.t.duration || 210000, 360000);
    songs.push({ track: e.t, plays: n });
    if (e.first >= from && e.first < to) fresh++;
    const artist = String(e.t.artist || '').split(/,|&| x | feat\.?/i)[0].trim();
    if (artist) {
      const a = artists.get(artist) || { artist, plays: 0, art: e.t.artwork, tracks: [] };
      a.plays += n;
      a.tracks.push(e.t);
      artists.set(artist, a);
    }
    if (e.t.genre) genres.set(e.t.genre, (genres.get(e.t.genre) || 0) + n);
    if (isYear) {
      for (let mo = 0; mo < 12; mo++) {
        const k = playsWithin(e, new Date(year, mo, 1).getTime(), new Date(year, mo + 1, 1).getTime());
        if (!k) continue;
        const M = months[mo];
        M.plays += k;
        M.ms += k * Math.min(e.t.duration || 210000, 360000);
        if (!M.top || k > M.top.plays) M.top = { track: e.t, plays: k };
      }
    }
    const songDays = new Map();
    for (const t of e.times) {
      if (t < from || t >= to) continue;
      const d = new Date(t);
      const day = d.toDateString();
      hours[d.getHours()]++;
      days.add(day);
      if (!first || t < first.at) first = { track: e.t, at: t };
      const D = perDay.get(day) || { plays: 0, ms: 0, at: t };
      D.plays++;
      D.ms += Math.min(e.t.duration || 210000, 360000);
      perDay.set(day, D);
      songDays.set(day, (songDays.get(day) || 0) + 1);
    }
    for (const [day, k] of songDays) if (k >= 3 && (!repeat || k > repeat.plays)) repeat = { track: e.t, plays: k, at: perDay.get(day).at };
  }
  songs.sort((a, b) => b.plays - a.plays);
  const topArtists = [...artists.values()].sort((a, b) => b.plays - a.plays).slice(0, 5);
  const genreList = [...genres.entries()].sort((a, b) => b[1] - a[1]);
  const topGenres = genreList.slice(0, 3).map(([g]) => g);
  const genreTotal = genreList.reduce((t, [, n]) => t + n, 0);
  const bigDay = [...perDay.values()].sort((a, b) => b.ms - a.ms)[0] || null;
  // When you listen most: morning, afternoon, evening or night.
  const parts = PART.map(([a, b, name]) => [name, hours.reduce((s, v, h) => s + ((h >= a && h < b) || (b > 24 && h < b - 24) ? v : 0), 0)]);
  const when = parts.sort((a, b) => b[1] - a[1])[0];
  // Longest run of days in a row with music.
  let streak = 0;
  let run = 0;
  // Day by day by the calendar (adding 24 hours would repeat or skip a day when clocks change).
  for (let d = new Date(from); d.getTime() < Math.min(to, Date.now() + 1); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    if (days.has(d.toDateString())) streak = Math.max(streak, ++run);
    else run = 0;
  }
  return {
    plays,
    minutes: Math.round(ms / 60000),
    songs: songs.length,
    top: songs.slice(0, 5),
    topTracks: songs.slice(0, 50).map((s) => s.track),
    artists: topArtists,
    artistCount: artists.size,
    genres: topGenres,
    when: when && when[1] > 0 ? when[0] : null,
    days: days.size,
    streak,
    fresh,
    first,
    bigDay: bigDay && bigDay.plays >= 3 ? { at: bigDay.at, plays: bigDay.plays, minutes: Math.round(bigDay.ms / 60000) } : null,
    repeat,
    hours,
    genreShares: genreTotal ? genreList.slice(0, 4).map(([name, n]) => ({ name, share: Math.round((n / genreTotal) * 100) })) : [],
    artistShare: topArtists[0] ? Math.round((topArtists[0].plays / Math.max(1, plays)) * 100) : 0,
    months: isYear ? months.map((M, i) => ({ name: MONTHS[i], minutes: Math.round(M.ms / 60000), top: M.top })) : null,
  };
}

// Last month's recap is "ready" in the first week of a month, if there's enough in it.
export function freshMonthly() {
  const now = new Date();
  if (now.getDate() > 7) return null;
  const last = periods(now)[1];
  const r = makeRecap(last);
  return r.plays >= 10 ? { ...last, recap: r } : null;
}
