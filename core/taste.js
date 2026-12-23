// Listening stats and taste from a viewer's play history.
// Shared by the PC server (data/viewers.json) and the Android app (on the phone).
// A play: { at, trackId, title, artist, artistId, album, albumId, artwork, preview, duration, seconds }

export function statsFor(history) {
  const artists = new Map();
  const songs = new Map();
  let seconds = 0;
  for (const p of history) {
    seconds += p.seconds || 0;
    const main = (p.artist || '').split(/,|&/)[0].trim();
    if (main) artists.set(main, (artists.get(main) || 0) + 1);
    const s = songs.get(p.trackId) || { ...p, count: 0 };
    s.count++;
    songs.set(p.trackId, s);
  }
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  return {
    plays: history.length,
    minutes: Math.round(seconds / 60),
    artists: artists.size,
    topArtists: top(artists).slice(0, 5).map(([name, count]) => ({ name, count })),
    topSongs: [...songs.values()].sort((a, b) => b.count - a.count).slice(0, 5),
  };
}

// What a viewer likes, for building their mixes.
export function tasteFor(history) {
  const main = (s) => String(s || '').split(/,|&| x | feat\.?/i)[0].trim();
  const artistCount = new Map();
  const songCount = new Map();
  for (const p of history) {
    if (/^pod:/.test(p.trackId || '')) continue; // podcast episodes don't shape music mixes
    const a = main(p.artist);
    if (a) artistCount.set(a, (artistCount.get(a) || 0) + 1);
    const s = songCount.get(p.trackId) || { p, n: 0 };
    s.n++;
    s.p = p; // latest copy
    songCount.set(p.trackId, s);
  }
  const ranked = [...artistCount.entries()].sort((a, b) => b[1] - a[1]);
  const repeats = [...songCount.values()]
    .filter((s) => s.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, 30)
    .map(({ p }) => ({
      id: p.trackId,
      videoId: p.trackId.startsWith('yt:') ? p.trackId.slice(3) : undefined,
      title: p.title,
      artist: p.artist,
      artistId: p.artistId,
      album: p.album,
      albumId: p.albumId,
      artwork: p.artwork,
      preview: p.preview,
      duration: p.duration,
    }));
  return { plays: history.length, topArtists: ranked.slice(0, 4).map(([n]) => n), playedArtists: ranked.map(([n]) => n), repeats };
}

/* ---------- Checking what a viewer sends ---------- */

export const clean = (s, max) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

export function validateProfile({ name, age }) {
  const n = clean(name, 40);
  const a = Number(age);
  if (!n) throw Object.assign(new Error('Please tell us your name'), { status: 400 });
  if (!Number.isInteger(a) || a < 5 || a > 120) throw Object.assign(new Error('Please enter an age between 5 and 120'), { status: 400 });
  return { name: n, age: a };
}

// Songs come from Apple's catalog (numeric IDs), YouTube playlists ("yt:" + video ID),
// Neevora Originals ("own:"), free songs from Audius ("aud:"), the listener's own
// songs ("up:"), songs from community libraries ("com:") or songs stored on
// the listener's phone ("loc:" + Android's media id), and open podcast episodes
// ("pod:" + a hash of the episode, core/podcasts.js).
export const SONG_ID = /^(\d+|yt:[\w-]{11}|sp:[A-Za-z0-9]{22}|tx:[a-f0-9]{16}|own:[a-z0-9-]{1,80}|aud:[\w-]{1,40}|up:[a-z0-9]{1,40}|com:[a-f0-9]{12}|loc:\d{1,20}|pod:[a-f0-9]{16})$/;
const SAFE_ART = /^(https:\/\/([a-z0-9.-]+\.mzstatic\.com|i\.ytimg\.com)\/|\/media\/originals\/[\w.-]+$)/i;

// When a play ended, by the listener's own clock: not in the future, not over 30 days old.
export function playTime(at) {
  const t = /^\d{4}-\d{2}-\d{2}T/.test(at || '') ? Date.parse(at) : NaN;
  const fair = t <= Date.now() + 5 * 60000 && t >= Date.now() - 30 * 86400000;
  return new Date(fair ? t : Date.now()).toISOString();
}
// The same play sent twice (the page closed before the reply came).
export const alreadySaved = (history, p) => history.slice(-200).some((h) => h.at === p.at && h.trackId === p.trackId);

// One play, checked and trimmed (or an error for a bad song).
export function playRecord(t, at = new Date().toISOString()) {
  if (!t || !SONG_ID.test(String(t.id || ''))) throw Object.assign(new Error('Missing song'), { status: 400 });
  return {
    at,
    trackId: String(t.id),
    title: clean(t.title, 200),
    artist: clean(t.artist, 200),
    artistId: /^\d+$/.test(String(t.artistId || '')) ? String(t.artistId) : null,
    album: clean(t.album, 200),
    albumId: /^\d+$/.test(String(t.albumId || '')) ? String(t.albumId) : null,
    // Audius covers come from many community servers, so any https picture is kept for those.
    artwork: SAFE_ART.test(t.artwork || '') || /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/community\/libraries\/[a-f0-9]{12}\/cover(\?v=\d+)?$/.test(t.artwork || '') || (/^(aud|pod):/.test(String(t.id)) && /^https:\/\/[^\s"'<>]{1,300}$/.test(t.artwork || '')) ? t.artwork : null,
    preview: /^https:\/\/audio-ssl\.itunes\.apple\.com\//i.test(t.preview || '') ? t.preview : null,
    duration: Number(t.duration) || 0,
    seconds: Math.max(0, Math.min(3600, Math.round(Number(t.seconds) || 0))),
    // For weekly stats and the Music DNA.
    genre: clean(t.genre, 60),
    year: /^\d{4}$/.test(String(t.year || '')) ? String(t.year) : '',
  };
}
