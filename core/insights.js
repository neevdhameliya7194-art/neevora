// Weekly listening stats and "Music DNA" from a listener's play history.
// Plain counting on the device or server: no AI service.
// A play: { at, trackId, title, artist, album, genre, year, duration, seconds }
import { LANGS, MOODS, langOf, moodsOf } from './moods.js';

const DAY = 24 * 60 * 60 * 1000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const mainArtist = (s) => String(s || '').split(/,|&| x | feat\.?/i)[0].trim();

// Monday 00:00 of the week `t` is in, in the listener's time zone (offset in minutes, as from getTimezoneOffset).
function weekStart(t, offset) {
  const local = new Date(t - offset * 60000);
  const day = (local.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - day) + offset * 60000;
}
const localHour = (t, offset) => new Date(t - offset * 60000).getUTCHours();

function top(map, n) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}
function shares(map, total, n = 6) {
  if (!total) return [];
  return top(map, n).map(([name, count]) => ({ name, share: Math.round((count / total) * 100) }));
}

function weekOf(plays, from, offset) {
  const to = from + 7 * DAY;
  const list = plays.filter((p) => p.t >= from && p.t < to);
  const days = Array.from({ length: 7 }, (_, i) => ({ label: DAYS[(i + 1) % 7], minutes: 0, plays: 0 }));
  const artists = new Map();
  const songs = new Map();
  let seconds = 0;
  for (const p of list) {
    const d = Math.min(6, Math.floor((p.t - from) / DAY));
    days[d].minutes += (p.seconds || 0) / 60;
    days[d].plays++;
    seconds += p.seconds || 0;
    const a = mainArtist(p.artist);
    if (a) artists.set(a, (artists.get(a) || 0) + 1);
    const s = songs.get(p.trackId) || { ...p, count: 0 };
    s.count++;
    songs.set(p.trackId, s);
  }
  for (const d of days) d.minutes = Math.round(d.minutes);
  return {
    from: new Date(from).toISOString(),
    plays: list.length,
    minutes: Math.round(seconds / 60),
    artists: artists.size,
    days,
    topArtists: top(artists, 5).map(([name, count]) => ({ name, count })),
    topSongs: [...songs.values()].sort((a, b) => b.count - a.count).slice(0, 5),
    hours: list.map((p) => localHour(p.t, offset)),
  };
}

/**
 * history: plays, oldest first. now: ms. offset: the listener's time-zone offset (minutes).
 * liked: liked songs (with genres), used when the history has few genres yet.
 */
export function insightsFor(history, { now = Date.now(), offset = 0, liked = [] } = {}) {
  const plays = (history || []).map((p) => ({ ...p, t: Date.parse(p.at) || 0 })).filter((p) => p.t > 0);
  const thisWeek = weekStart(now, offset);
  const week = weekOf(plays, thisWeek, offset);
  const last = weekOf(plays, thisWeek - 7 * DAY, offset);
  delete last.hours;

  // Days in a row with some listening, up to today.
  const daysWith = new Set(plays.map((p) => Math.floor((p.t - offset * 60000) / DAY)));
  let streak = 0;
  for (let d = Math.floor((now - offset * 60000) / DAY); daysWith.has(d); d--) streak++;
  if (!streak && daysWith.has(Math.floor((now - offset * 60000) / DAY) - 1)) {
    for (let d = Math.floor((now - offset * 60000) / DAY) - 1; daysWith.has(d); d--) streak++;
  }

  const change = last.minutes ? Math.round(((week.minutes - last.minutes) / last.minutes) * 100) : null;
  const hours = week.hours.length >= 3 ? week.hours : plays.slice(-200).map((p) => localHour(p.t, offset));
  delete week.hours;

  return { week: { ...week, change, streak }, lastWeek: last, dna: dnaOf(plays, hours, liked) };
}

function dnaOf(plays, hours, liked) {
  const recent = plays.slice(-1000);
  if (recent.length < 5) return { ready: false, plays: recent.length };

  // Genres: from plays that carry one (newer versions save it), topped up with liked songs.
  const genres = new Map();
  let genreTotal = 0;
  const add = (g, w = 1) => {
    if (!g) return;
    genres.set(g, (genres.get(g) || 0) + w);
    genreTotal += w;
  };
  for (const p of recent) add(p.genre);
  if (genreTotal < 10) for (const t of liked.slice(0, 200)) add(t.genre, 0.5);

  const langs = new Map();
  const moods = new Map();
  const eras = new Map();
  let langTotal = 0;
  let moodTotal = 0;
  let eraTotal = 0;
  const artists = new Map();
  const songs = new Map();
  let length = 0;
  let lengthN = 0;
  for (const p of recent) {
    const l = langOf(p);
    if (l) {
      langs.set(LANGS[l].name, (langs.get(LANGS[l].name) || 0) + 1);
      langTotal++;
    } else if (p.genre || /^[\x00-\x7f]*$/.test(p.title || '')) {
      langs.set('International', (langs.get('International') || 0) + 1);
      langTotal++;
    }
    for (const m of moodsOf(p)) {
      moods.set(MOODS[m].name, (moods.get(MOODS[m].name) || 0) + 1);
      moodTotal++;
    }
    const y = Number(p.year);
    if (y > 1900) {
      const era = y >= 2020 ? '2020s' : y >= 2010 ? '2010s' : y >= 2000 ? '2000s' : y >= 1990 ? '90s' : y >= 1980 ? '80s' : 'Before 1980';
      eras.set(era, (eras.get(era) || 0) + 1);
      eraTotal++;
    }
    const a = mainArtist(p.artist);
    if (a) artists.set(a, (artists.get(a) || 0) + 1);
    songs.set(p.trackId, (songs.get(p.trackId) || 0) + 1);
    if (p.duration > 0) {
      length += p.duration;
      lengthN++;
    }
  }

  const n = recent.length;
  const topArtist = top(artists, 1)[0];
  const loyalty = topArtist ? Math.round((topArtist[1] / n) * 100) : 0;
  const explorer = Math.min(100, Math.round((artists.size / n) * 160));
  const repeats = [...songs.values()].filter((c) => c >= 3).reduce((s, c) => s + c, 0);
  const repeat = Math.round((repeats / n) * 100);

  const parts = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  for (const h of hours) {
    if (h >= 5 && h < 12) parts.morning++;
    else if (h >= 12 && h < 17) parts.afternoon++;
    else if (h >= 17 && h < 22) parts.evening++;
    else parts.night++;
  }
  const time = Object.entries(parts).sort((a, b) => b[1] - a[1])[0][0];
  const TIME = { morning: 'an early riser', afternoon: 'a daytime listener', evening: 'an evening listener', night: 'a night owl' };

  const genreList = shares(genres, genreTotal);
  const langList = shares(langs, langTotal, 5);
  const moodList = shares(moods, moodTotal, 5);
  const eraList = shares(eras, eraTotal, 6);

  // A few plain sentences.
  const lines = [];
  lines.push(`You're ${TIME[time]}: most of your listening happens in the ${time}.`);
  if (langList[0]) lines.push(`${langList[0].share}% of what you play is ${langList[0].name}${langList[1] ? `, then ${langList[1].name} (${langList[1].share}%)` : ''}.`);
  if (topArtist && loyalty >= 20) lines.push(`Loyal fan: ${loyalty}% of your plays are ${topArtist[0]}.`);
  else if (explorer >= 60) lines.push(`Explorer: you've played ${artists.size} different artists lately.`);
  if (moodList[0]) lines.push(`Your music leans ${moodList[0].name.toLowerCase()}${moodList[1] ? ` and ${moodList[1].name.toLowerCase()}` : ''}.`);
  if (repeat >= 40) lines.push(`You love a repeat: ${repeat}% of your plays are songs you've heard 3+ times.`);
  if (eraList[0]) lines.push(`Your favourite era: ${eraList[0].name}.`);

  return {
    ready: true,
    plays: n,
    genres: genreList,
    languages: langList,
    moods: moodList,
    eras: eraList,
    explorer,
    loyalty,
    repeat,
    topArtist: topArtist ? topArtist[0] : null,
    time,
    timeOfDay: parts,
    avgSongMinutes: lengthN ? Math.round((length / lengthN / 60000) * 10) / 10 : null,
    lines,
  };
}
