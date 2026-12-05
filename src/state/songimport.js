// Bring a song list (from Spotify, Apple Music, any app, or typed) into
// Neevora as a playlist.
//
// The playlist appears at once, with every song. Then, quietly in the
// background while Neevora is open, each song is looked up: songs from Spotify
// links get their name (Spotify's public link preview), and every song is
// matched to Neevora's catalog (cover, album, length, the right recording).
// One song every few seconds, which Apple's catalog allows. A song that isn't
// in the catalog still plays: Neevora finds it on YouTube by its name and artist.
import { api } from '../lib/api.js';
import { likeness, parseSongList } from '../../core/songlist.js';
import { library } from './library.js';

const GAP = 3200; // between lookups
const RETRY = 30000; // after a failed lookup

// A short, stable id for a song known only by its name and artist.
function textId(title, artist) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const s = `${title}|${artist}`.toLowerCase();
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0;
    h2 = Math.imul(h2 ^ s.charCodeAt(i), 2246822519) >>> 0;
  }
  return 'tx:' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function toTrack(it) {
  return {
    id: it.spotify ? 'sp:' + it.spotify : textId(it.title, it.artist),
    title: it.title || 'Song from Spotify',
    artist: it.artist || '',
    artistId: null,
    album: it.album || '',
    albumId: null,
    artwork: null,
    duration: it.duration || 0,
    preview: null,
    pending: true, // still to be looked up
    ...(it.spotify ? { link: 'https://open.spotify.com/track/' + it.spotify } : {}),
  };
}

// -> { id, count, more }
export function importSongList(text, name) {
  const { items, more } = parseSongList(text);
  if (!items.length) throw new Error('No songs found. Paste one song per line ("Song - Artist"), song links copied from Spotify, or a CSV export.');
  const fromSpotify = items.some((i) => i.spotify);
  const id = Date.now().toString(36);
  const playlist = {
    id,
    name: (name || '').trim().slice(0, 80) || (fromSpotify ? 'From Spotify' : 'Imported songs'),
    tracks: items.map(toTrack),
    created: Date.now(),
    imported: { from: fromSpotify ? 'spotify' : 'list', at: Date.now() },
  };
  library.set((s) => ({ playlists: [...s.playlists, playlist] }));
  startMatching();
  return { id, count: items.length, more };
}

// Songs still to look up, across all imported playlists.
export const pendingIn = (pl) => pl?.tracks?.filter((t) => t.pending).length || 0;
function nextPending() {
  for (const pl of library.get().playlists) {
    if (!pl.imported) continue;
    const i = pl.tracks.findIndex((t) => t.pending);
    if (i >= 0) return { pl, i, t: pl.tracks[i] };
  }
  return null;
}

function replaceTrack(plId, oldId, track) {
  library.set((s) => ({
    playlists: s.playlists.map((p) => (p.id === plId ? { ...p, tracks: p.tracks.map((t) => (t.id === oldId && t.pending ? track : t)) } : p)),
  }));
}

// Spotify's public link preview: the song's name and cover (no key needed).
async function spotifyPreview(trackId) {
  const res = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + trackId));
  if (!res.ok) throw new Error('preview ' + res.status);
  const j = await res.json();
  return { title: j.title || '', artwork: j.thumbnail_url || null };
}

// Remixes, covers and other versions: only when the list asked for one.
const VERSION = /\b(lo-?fi|flip|remix|slowed|reverb|sped|nightcore|cover|karaoke|instrumental|live|mashup|unplugged|acoustic|reprise|8d|edit|mix)\b/i;
const plain = (s) => String(s || '').replace(/\((?:from|feat|ft|with)[^)]*\)|\[[^\]]*\]/gi, '');

// The catalog song that is this song, if there is one.
function bestMatch(t, songs) {
  let best = null;
  let score = 0;
  for (const s of songs) {
    const ti = likeness(t.title, s.title);
    const ar = t.artist ? likeness(t.artist, s.artist) : 0.6;
    if (ti < 0.75 || ar < 0.5) continue;
    let sc = ti * 0.6 + ar * 0.4;
    if (VERSION.test(plain(s.title)) && !VERSION.test(plain(t.title))) sc -= 0.5;
    // The closer the names are word for word, the better ("Kesariya" over "Kesariya Rap").
    const extra = plain(s.title).split(/\s+/).filter(Boolean).length - plain(t.title).split(/\s+/).filter(Boolean).length;
    sc -= Math.max(0, extra) * 0.06;
    if (t.duration && s.duration) sc -= Math.min(0.3, Math.abs(t.duration - s.duration) / 600000);
    if (sc > score) {
      score = sc;
      best = s;
    }
  }
  return best;
}

async function lookUp({ pl, t }) {
  let track = { ...t };
  if (track.id.startsWith('sp:') && (!t.artist || track.title === 'Song from Spotify')) {
    const p = await spotifyPreview(track.id.slice(3));
    if (p.title) track.title = p.title;
    if (p.artwork) track.artwork = p.artwork;
  }
  const q = `${track.title} ${track.artist}`.replace(/\s*\((from|feat|ft)[^)]*\)/gi, '').trim();
  const { songs = [] } = await api.findSong(q.slice(0, 150));
  const found = bestMatch(track, songs);
  if (found) {
    // Neevora's own catalog song (keeps its Spotify link to open it there).
    replaceTrack(pl.id, t.id, { ...found, link: track.link || found.link, imported: true });
  } else {
    const { pending, ...rest } = track; // eslint-disable-line no-unused-vars
    replaceTrack(pl.id, t.id, { ...rest, unmatched: true });
  }
}

let running = false;
export async function startMatching() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const job = nextPending();
      if (!job) break;
      if (!navigator.onLine) {
        await new Promise((r) => setTimeout(r, RETRY));
        continue;
      }
      try {
        await lookUp(job);
        await new Promise((r) => setTimeout(r, GAP));
      } catch {
        // Busy or offline: try again later. A song that keeps failing (removed
        // from Spotify, say) is left as it is after three tries.
        const tries = (job.t.tries || 0) + 1;
        if (tries >= 3) {
          const { pending, tries: _t, ...rest } = job.t; // eslint-disable-line no-unused-vars
          replaceTrack(job.pl.id, job.t.id, { ...rest, unmatched: true });
        } else {
          replaceTrack(job.pl.id, job.t.id, { ...job.t, tries });
          await new Promise((r) => setTimeout(r, RETRY));
        }
      }
    }
  } finally {
    running = false;
  }
}

// Carry on with any unfinished list when Neevora opens.
setTimeout(() => nextPending() && startMatching(), 8000);
