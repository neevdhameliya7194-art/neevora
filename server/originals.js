// Neevora Originals: songs uploaded to this Neevora (media/originals),
// listed by `npm run add-song`. They play in full from this server.
// Listing/search/pages live in core/originals.js (shared with the Android app,
// which carries the songs inside it).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALBUM_ID, createOriginals } from '../core/originals.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const mediaDir = path.join(root, 'media');
const catalogFile = path.join(mediaDir, 'originals', 'catalog.json');

export { ALBUM_ID };

let songs = [];
function loadCatalog() {
  try {
    songs = JSON.parse(fs.readFileSync(catalogFile, 'utf8')).songs || [];
  } catch {
    songs = [];
  }
}
loadCatalog();
// Pick up songs added while Neevora is running.
try {
  fs.watchFile(catalogFile, { interval: 3000 }, loadCatalog);
} catch {
  /* no catalog yet */
}

const originals = createOriginals(() => songs);
export const originalTracks = originals.tracks;
export const searchOriginals = originals.search;
export const originalArtist = originals.artist;
export const originalAlbum = originals.album;
export const originalLyrics = originals.lyrics;

/* ---------- Serving the audio and covers (with seeking) ---------- */
const TYPES = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

export async function serveMedia(req, res) {
  const rel = decodeURIComponent(new URL(req.url, 'http://local').pathname).replace(/^\/media\//, '');
  const file = path.join(mediaDir, rel);
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type || (!file.startsWith(mediaDir + path.sep)) || rel.includes('..')) return res.writeHead(404).end();
  let stat;
  try {
    stat = await fsp.stat(file);
  } catch {
    return res.writeHead(404).end();
  }
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' };
  // Range requests let the player seek without downloading the whole song.
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) {
    let start = m[1] ? Number(m[1]) : stat.size - Number(m[2]);
    let end = m[1] && m[2] ? Number(m[2]) : stat.size - 1;
    if (start >= stat.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}
