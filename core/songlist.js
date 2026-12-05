// Reads a pasted (or loaded) song list, from anywhere:
//  - Spotify: songs copied from a playlist (select all, copy: one song link per
//    line, https://open.spotify.com/track/…), or a CSV export (Exportify and
//    similar tools: "Track Name", "Artist Name(s)", …)
//  - Apple Music, YouTube Music or any other app's export (CSV with a name and
//    artist column), or a plain list: "Song – Artist", "Song by Artist",
//    "1. Song - Artist"
// Gives back the songs, at most 500. Nothing is looked up here.
export const MAX_LIST = 500;

const SPOTIFY_TRACK = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/;
const SPOTIFY_LIST = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album)\/[A-Za-z0-9]{22}|spotify:(playlist|album):[A-Za-z0-9]{22}/;

// A link to a whole Spotify playlist or album (which can't be read: see the import screen).
export const spotifyListLink = (text) => {
  const m = SPOTIFY_LIST.exec(String(text || ''));
  return m ? m[1] || m[2] : null;
};

// CSV, with quoted fields ("a, b" and "" inside quotes).
function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === ';' || c === '\t') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const pick = (header, names) => header.findIndex((h) => names.some((n) => h === n));
function fromCsv(text) {
  const rows = csvRows(text);
  if (rows.length < 2) return null;
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const title = pick(header, ['track name', 'title', 'song', 'song name', 'name', 'track']);
  const artist = pick(header, ['artist name(s)', 'artist name', 'artists', 'artist', 'artist(s)']);
  if (title < 0 || artist < 0) return null;
  const album = pick(header, ['album name', 'album', 'album title']);
  const dur = pick(header, ['duration (ms)', 'duration_ms', 'duration', 'time']);
  const uri = pick(header, ['track uri', 'spotify uri', 'uri', 'spotify id', 'track id', 'id']);
  const out = [];
  for (const r of rows.slice(1)) {
    const t = (r[title] || '').trim();
    if (!t) continue;
    let ms = Number(r[dur]) || 0;
    if (!ms && /^\d+:\d{2}$/.test((r[dur] || '').trim())) {
      const [m, s] = r[dur].trim().split(':').map(Number);
      ms = (m * 60 + s) * 1000;
    }
    if (ms > 0 && ms < 30000) ms *= 1000; // seconds, not milliseconds
    const sp = SPOTIFY_TRACK.exec(r[uri] || '')?.[1] || (/^[A-Za-z0-9]{22}$/.test((r[uri] || '').trim()) ? r[uri].trim() : null);
    out.push({
      title: t,
      // "Artist A;Artist B" or "Artist A, Artist B"
      artist: (r[artist] || '')
        .split(/\s*[;|]\s*/)
        .filter(Boolean)
        .join(', ')
        .trim(),
      album: album >= 0 ? (r[album] || '').trim() : '',
      duration: ms,
      spotify: sp,
    });
  }
  return out;
}

// "Song - Artist", "Song – Artist", "Song by Artist", "Artist: Song", with numbers or bullets in front.
function fromLine(line) {
  const sp = SPOTIFY_TRACK.exec(line);
  if (sp) return { spotify: sp[1], title: '', artist: '' };
  let l = line
    .replace(/^\s*(?:\d{1,4}[.):-]\s+|[-*•▶►]\s*)/, '')
    .replace(/\s*\(?\b\d{1,2}:\d{2}\)?\s*$/, '') // a time at the end
    .trim();
  if (!l || /^https?:\/\//.test(l) || l.length > 200) return null;
  let m = /^(.+?)\s+[-–—|]\s+(.+)$/.exec(l) || /^(.+?)\s+by\s+(.+)$/i.exec(l);
  if (m) return { title: m[1].trim(), artist: m[2].trim() };
  m = /^(.+?)\t(.+)$/.exec(l);
  if (m) return { title: m[1].trim(), artist: m[2].trim() };
  return { title: l, artist: '' };
}

export function parseSongList(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const csv = /^[^\n]*(track name|artist name|title|artist)[^\n]*[,;\t]/i.test(src) ? fromCsv(src) : null;
  const items = csv || src.split(/\r?\n/).map(fromLine).filter(Boolean);
  // The same song twice: keep the first.
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const key = it.spotify || `${it.title}|${it.artist}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
    if (out.length >= MAX_LIST) break;
  }
  return { items: out, format: csv ? 'csv' : 'lines', more: items.length > MAX_LIST };
}

// How alike two song names (or artists) are, 0..1 (word overlap, ignoring
// brackets like "(From …)", "feat." and punctuation).
export function likeness(a, b) {
  const words = (s) =>
    new Set(
      String(s || '')
        .toLowerCase()
        .replace(/\((?:from|feat|ft|with)[^)]*\)|\[[^\]]*\]|\bfeat\.?.*$|\bft\.?.*$/g, '')
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter(Boolean),
    );
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / Math.min(A.size, B.size);
}
