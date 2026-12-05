// Community libraries: listeners publish their own songs for everyone on Neevora.
// Song files and covers live in Workers KV (free: 1 GB, files up to 25 MB);
// the library details live in D1. Everything here answers cross-site requests
// (the website and the Android app both call it directly).
//
//   GET    /community/libraries?q=              published libraries
//   GET    /community/mine                      the caller's libraries (X-Viewer)
//   POST   /community/libraries                 new (hidden) library {name, artist, about, genre}
//   GET    /community/libraries/:id             a library and its songs
//   PATCH  /community/libraries/:id             edit details (owner)
//   POST   /community/libraries/:id/publish     show it to everyone (needs a song)
//   PUT    /community/libraries/:id/order       {ids:[...]} reorder songs (owner)
//   PUT    /community/libraries/:id/cover       image body (owner); DELETE removes it
//   GET    /community/libraries/:id/cover       the cover picture
//   DELETE /community/libraries/:id             delete it and its songs (owner or admin)
//   POST   /community/libraries/:id/songs?title&duration   audio body (owner)
//   PATCH  /community/songs/:id                 {title} (owner)
//   DELETE /community/songs/:id[?last=1]        remove a song (owner or admin); the last
//                                               song of a published library needs last=1
//                                               and deletes the library with it
//   GET    /community/songs/:id/audio           the song (supports Range, for seeking)
//   POST   /community/report {lib, song, reason}
//   POST   /community/youtube {idToken, channel}   a YouTube channel as a library (owner accounts or ADMIN_TOKEN, see channels.js)

import { verifyIdToken } from './account.js';
import { findChannel, freshen, isOwnerAccount, syncChannel } from './channels.js';
import { bearer, sameSecret, withinBudget } from './guard.js';

const MB = 1024 * 1024;
const DEVICE_DAY_BYTES = 150 * MB; // song uploads per device per day
export const LIMITS = {
  songBytes: 20 * MB, // per song (KV allows 25 MB)
  ownerBytes: 150 * MB, // per listener
  totalBytes: 900 * MB, // all of Neevora (the free KV plan holds 1 GB)
  songsPerLibrary: 50,
  librariesPerOwner: 10,
  coverBytes: 400 * 1024,
};
export const GENRES = ['', 'Pop', 'Hip-Hop/Rap', 'R&B/Soul', 'Rock', 'Electronic', 'Lo-Fi', 'Indie', 'Acoustic', 'Bollywood', 'Classical', 'Devotional', 'Folk', 'Jazz', 'Instrumental', 'Other'];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Viewer, Authorization, Range',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
  'Access-Control-Max-Age': '86400',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (status, error, extra = {}) => json(status, { error, ...extra });
const now = () => new Date().toISOString();
const isViewer = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const isKey = (id) => typeof id === 'string' && /^[a-f0-9]{12}$/.test(id);
const newKey = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');

// Plain one-line text: no control characters, trimmed, at most `max` characters.
function text(v, max) {
  return String(v ?? '')
    .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
// A description may keep its line breaks.
function para(v, max) {
  return String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

// The listener's private ID is never stored: only a one-way fingerprint of it.
async function ownerOf(req) {
  const id = req.headers.get('x-viewer');
  if (!isViewer(id)) return null;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('neevora-owner:' + id));
  return [...new Uint8Array(bytes)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}
const isAdmin = (req, env) => sameSecret(bearer(req), env.ADMIN_TOKEN);

// What kind of audio a file really is (from its first bytes, not its name).
export function audioType(b) {
  const s = (i, n) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length < 12) return null;
  if (s(0, 3) === 'ID3') return 'audio/mpeg';
  if (s(0, 4) === 'fLaC') return 'audio/flac';
  if (s(0, 4) === 'OggS') return 'audio/ogg';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') return 'audio/wav';
  if (s(4, 4) === 'ftyp') return 'audio/mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac'; // ADTS
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg'; // MP3 frame
  return null;
}
function imageType(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

async function readJson(req) {
  const t = await req.text();
  if (t.length > 16000) throw Object.assign(new Error('Request too large'), { status: 413 });
  try {
    return t ? JSON.parse(t) : {};
  } catch {
    throw Object.assign(new Error('Bad request'), { status: 400 });
  }
}

// Reads a request body up to `max` bytes (refusing anything bigger).
async function readBytes(req, max, tooBig) {
  const declared = Number(req.headers.get('content-length'));
  if (declared > max) throw Object.assign(new Error(tooBig), { status: 413 });
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.length > max) throw Object.assign(new Error(tooBig), { status: 413 });
  return buf;
}

const libOut = (r) => ({
  id: r.id,
  name: r.name,
  artist: r.artist,
  about: r.about || '',
  genre: r.genre || '',
  cover: r.cover_v ? `/community/libraries/${r.id}/cover?v=${r.cover_v}` : null,
  published: Boolean(r.published),
  songCount: r.song_count ?? 0,
  duration: r.total_ms ?? 0,
  created: r.created,
  updated: r.updated,
  youtube: Boolean(r.is_channel),
});
const songOut = (s) => ({ id: s.id, title: s.title, duration: s.duration, size: s.size, audio: `/community/songs/${s.id}/audio` });
// A song from a YouTube channel library: plays in YouTube's player (no file here).
const videoOut = (v) => ({ id: v.id, title: v.title, duration: v.duration, videoId: v.video, artwork: v.artwork, youtube: true });

const LIB_SELECT = `SELECT l.*,
  (SELECT COUNT(*) FROM csongs s WHERE s.lib = l.id) + (SELECT COUNT(*) FROM cvideos v WHERE v.lib = l.id) AS song_count,
  (SELECT COALESCE(SUM(duration), 0) FROM csongs s WHERE s.lib = l.id) + (SELECT COALESCE(SUM(duration), 0) FROM cvideos v WHERE v.lib = l.id) AS total_ms,
  EXISTS (SELECT 1 FROM cchannels c WHERE c.lib = l.id) AS is_channel FROM clibs l`;

async function getLib(env, id) {
  if (!isKey(id)) return null;
  return env.DB.prepare(`${LIB_SELECT} WHERE l.id = ?`).bind(id).first();
}

async function deleteLibrary(env, lib) {
  const { results } = await env.DB.prepare('SELECT id FROM csongs WHERE lib = ?').bind(lib.id).all();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM csongs WHERE lib = ?').bind(lib.id),
    env.DB.prepare('DELETE FROM cvideos WHERE lib = ?').bind(lib.id),
    env.DB.prepare('DELETE FROM cchannels WHERE lib = ?').bind(lib.id),
    env.DB.prepare('DELETE FROM clibs WHERE id = ?').bind(lib.id),
  ]);
  await Promise.all([...results.map((s) => env.MEDIA.delete('song:' + s.id)), lib.cover_v ? env.MEDIA.delete('cover:' + lib.id) : null]);
}

// Libraries that never got a song (an upload that was abandoned) are tidied away.
async function tidyDrafts(env, owner) {
  const old = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { results } = await env.DB.prepare(
    `${LIB_SELECT} WHERE l.owner = ? AND l.published = 0 AND l.created < ?`,
  ).bind(owner, old).all();
  for (const lib of results) if (!lib.song_count) await deleteLibrary(env, lib);
}

function details(b, partial) {
  const out = {};
  if (!partial || b.name !== undefined) {
    out.name = text(b.name, 60);
    if (out.name.length < 2) throw Object.assign(new Error('Give your library a name (at least 2 letters)'), { status: 400 });
  }
  if (!partial || b.artist !== undefined) {
    out.artist = text(b.artist, 40);
    if (out.artist.length < 2) throw Object.assign(new Error('Add your artist name (at least 2 letters)'), { status: 400 });
  }
  if (!partial || b.about !== undefined) out.about = para(b.about, 500);
  if (!partial || b.genre !== undefined) out.genre = GENRES.includes(b.genre) ? b.genre : '';
  return out;
}

// Serves a stored file, answering "Range" requests so players can seek.
async function serveFile(env, key, type, size, req) {
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  const base = { ...CORS, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' };
  if (!range) {
    const body = await env.MEDIA.get(key, { type: 'stream' });
    if (!body) return fail(404, 'This song is no longer available');
    return new Response(body, { headers: { ...base, 'Content-Length': String(size) } });
  }
  let start = range[1] === '' ? null : Number(range[1]);
  let end = range[2] === '' ? null : Number(range[2]);
  if (start == null) {
    start = Math.max(0, size - (end || 0));
    end = size - 1;
  } else if (end == null || end >= size) end = size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
  const all = await env.MEDIA.get(key, { type: 'arrayBuffer' });
  if (!all) return fail(404, 'This song is no longer available');
  return new Response(all.slice(start, end + 1), {
    status: 206,
    headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
  });
}

export async function community(req, env, parts, allowed, device, meter) {
  const m = req.method;
  const url = new URL(req.url);
  if (m === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (!env.MEDIA) return fail(503, 'Community libraries are not set up yet');
  const [, kind, id, sub] = parts;

  try {
    // ---- Listening (anyone) ----
    if (kind === 'songs' && sub === 'audio' && (m === 'GET' || m === 'HEAD')) {
      if (!isKey(id)) return fail(404, 'No such song');
      const s = await env.DB.prepare('SELECT * FROM csongs WHERE id = ?').bind(id).first();
      if (!s) return fail(404, 'This song is no longer available');
      return serveFile(env, 'song:' + id, s.type, s.size, req);
    }
    if (kind === 'libraries' && sub === 'cover' && m === 'GET') {
      const lib = await getLib(env, id);
      if (!lib?.cover_v) return fail(404, 'No cover');
      const { value, metadata } = await env.MEDIA.getWithMetadata('cover:' + id, { type: 'stream' });
      if (!value) return fail(404, 'No cover');
      return new Response(value, { headers: { ...CORS, 'Content-Type': metadata?.type || 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
    }
    if (kind === 'libraries' && !id && m === 'GET') {
      const q = text(url.searchParams.get('q'), 60).toLowerCase();
      const where = q ? `AND (lower(l.name) LIKE ?1 OR lower(l.artist) LIKE ?1 OR lower(l.genre) LIKE ?1 OR EXISTS (SELECT 1 FROM csongs s WHERE s.lib = l.id AND lower(s.title) LIKE ?1))` : '';
      const stmt = env.DB.prepare(`${LIB_SELECT} WHERE l.published = 1 ${where} ORDER BY l.updated DESC LIMIT 100`);
      const { results } = await (q ? stmt.bind('%' + q.replace(/[%_]/g, '') + '%') : stmt).all();
      return json(200, { libraries: results.filter((r) => r.song_count > 0).map(libOut), genres: GENRES.filter(Boolean), limits: LIMITS });
    }

    const owner = await ownerOf(req);
    const admin = isAdmin(req, env);

    if (kind === 'libraries' && id && !sub && m === 'GET') {
      if (isKey(id)) await freshen(env, id, meter); // a YouTube channel library: pick up new uploads
      const lib = await getLib(env, id);
      const mine = Boolean(owner) && lib?.owner === owner;
      if (!lib || (!lib.published && !mine && !admin)) return fail(404, 'This library was removed or is not published');
      const { results } = await env.DB.prepare('SELECT * FROM csongs WHERE lib = ? ORDER BY pos, created').bind(id).all();
      const { results: videos } = await env.DB.prepare('SELECT * FROM cvideos WHERE lib = ? ORDER BY pos').bind(id).all();
      return json(200, { library: libOut(lib), songs: [...videos.map(videoOut), ...results.map(songOut)], mine, limits: LIMITS });
    }

    // ---- A YouTube channel as a library: only the owner's own accounts ----
    if (kind === 'youtube' && m === 'POST') {
      const b = await readJson(req);
      // The owner's signed-in account (from the app), or the owner's admin key (from the PC).
      const claims = admin ? null : await verifyIdToken(b.idToken);
      if (!admin && !isOwnerAccount(env, claims)) return fail(403, 'Only the owner of Neevora can add YouTube channels');
      if (!env.YOUTUBE_API_KEY) return fail(503, 'YouTube is not set up on the cloud');
      const c = await findChannel(env, b.channel, meter);
      const existing = await env.DB.prepare('SELECT * FROM cchannels WHERE channel = ?').bind(c.id).first();
      let libId = existing?.lib;
      if (!libId) {
        libId = newKey();
        const stamp = now();
        await env.DB.batch([
          env.DB.prepare('INSERT INTO clibs (id, owner, name, artist, about, genre, cover_v, published, rights_at, created, updated) VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)')
            .bind(libId, owner || 'owner:' + (claims?.sub || 'admin'), text(c.title, 60) || 'YouTube channel', text(c.title, 40) || 'YouTube', para(c.about, 500), GENRES.includes(b.genre) ? b.genre : '', stamp, stamp, stamp),
          env.DB.prepare('INSERT INTO cchannels (lib, channel, uploads, title, synced, latest, total) VALUES (?, ?, ?, ?, 0, NULL, 0)').bind(libId, c.id, c.uploads, c.title),
        ]);
        // The channel's picture as the cover.
        if (c.thumb) {
          try {
            const img = await fetch(c.thumb);
            const buf = new Uint8Array(await img.arrayBuffer());
            const type = imageType(buf);
            if (img.ok && type && buf.length <= LIMITS.coverBytes) {
              await env.MEDIA.put('cover:' + libId, buf, { metadata: { type } });
              await env.DB.prepare('UPDATE clibs SET cover_v = 1 WHERE id = ?').bind(libId).run();
            }
          } catch {
            /* no cover is fine */
          }
        }
      }
      const ch = await env.DB.prepare('SELECT * FROM cchannels WHERE lib = ?').bind(libId).first();
      const r = await syncChannel(env, ch, meter, true);
      return json(200, { library: libOut(await getLib(env, libId)), added: !existing, songs: r.count ?? 0 });
    }

    if (kind === 'report' && m === 'POST') {
      const b = await readJson(req);
      if (!isKey(b.lib)) return fail(400, 'Bad report');
      if (!(await allowed(env, device, 'report', 10, 3600 * 1000))) return fail(429, 'Thanks, we have your reports. Please try again later.');
      await env.DB.prepare('INSERT INTO creports (at, lib, song, reason, message) VALUES (?, ?, ?, ?, ?)')
        .bind(now(), b.lib, isKey(b.song) ? b.song : null, ['not-theirs', 'offensive', 'broken', 'other'].includes(b.reason) ? b.reason : 'other', para(b.message, 500))
        .run();
      return json(200, { ok: true });
    }

    // ---- Everything below needs the listener's profile ----
    if (!owner && !admin) return fail(401, 'Please make a Neevora profile first');

    if (kind === 'mine' && m === 'GET') {
      const { results } = await env.DB.prepare(`${LIB_SELECT} WHERE l.owner = ? ORDER BY l.updated DESC`).bind(owner).all();
      const used = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM csongs WHERE owner = ?').bind(owner).first();
      return json(200, { libraries: results.filter((r) => r.published || r.song_count).map(libOut), used: used?.n || 0, limits: LIMITS, genres: GENRES.filter(Boolean) });
    }

    if (kind === 'libraries' && !id && m === 'POST') {
      const b = await readJson(req);
      if (b.rights !== true) return fail(400, 'Please confirm these are your own songs');
      const d = details(b, false);
      await tidyDrafts(env, owner);
      const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM clibs WHERE owner = ?').bind(owner).first();
      if ((count?.n || 0) >= LIMITS.librariesPerOwner) return fail(409, `You can have up to ${LIMITS.librariesPerOwner} libraries`);
      if (!(await allowed(env, device, 'new-library', 10, 24 * 3600 * 1000))) return fail(429, 'You have made a lot of libraries today. Please try again tomorrow.');
      const key = newKey();
      await env.DB.prepare('INSERT INTO clibs (id, owner, name, artist, about, genre, cover_v, published, rights_at, created, updated) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)')
        .bind(key, owner, d.name, d.artist, d.about, d.genre, now(), now(), now())
        .run();
      return json(200, { library: libOut(await getLib(env, key)) });
    }

    // Songs: rename / remove
    if (kind === 'songs' && id && !sub && (m === 'PATCH' || m === 'DELETE')) {
      if (!isKey(id)) return fail(404, 'No such song');
      const s = await env.DB.prepare('SELECT * FROM csongs WHERE id = ?').bind(id).first();
      if (!s || (s.owner !== owner && !admin)) return fail(404, 'No such song');
      if (m === 'PATCH') {
        const b = await readJson(req);
        const title = text(b.title, 100);
        if (!title) return fail(400, 'The song needs a name');
        await env.DB.batch([
          env.DB.prepare('UPDATE csongs SET title = ? WHERE id = ?').bind(title, id),
          env.DB.prepare('UPDATE clibs SET updated = ? WHERE id = ?').bind(now(), s.lib),
        ]);
        return json(200, { song: songOut({ ...s, title }) });
      }
      const lib = await getLib(env, s.lib);
      if (lib && lib.song_count <= 1 && lib.published) {
        // The last song: the library goes with it (the app warns first).
        if (url.searchParams.get('last') !== '1') return fail(409, 'This is the last song. Removing it deletes the library.', { last: true });
        await deleteLibrary(env, lib);
        return json(200, { ok: true, libraryDeleted: true });
      }
      await env.DB.batch([env.DB.prepare('DELETE FROM csongs WHERE id = ?').bind(id), env.DB.prepare('UPDATE clibs SET updated = ? WHERE id = ?').bind(now(), s.lib)]);
      await env.MEDIA.delete('song:' + id);
      return json(200, { ok: true, libraryDeleted: false });
    }

    if (kind !== 'libraries' || !id) return fail(404, 'Unknown endpoint');
    const lib = await getLib(env, id);
    if (!lib || (lib.owner !== owner && !admin)) return fail(404, 'No such library');

    if (!sub && m === 'PATCH') {
      const d = details(await readJson(req), true);
      const keys = Object.keys(d);
      if (!keys.length) return json(200, { library: libOut(lib) });
      await env.DB.prepare(`UPDATE clibs SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated = ? WHERE id = ?`)
        .bind(...keys.map((k) => d[k]), now(), id)
        .run();
      return json(200, { library: libOut(await getLib(env, id)) });
    }
    if (!sub && m === 'DELETE') {
      await deleteLibrary(env, lib);
      return json(200, { ok: true });
    }
    if (sub === 'publish' && m === 'POST') {
      if (!lib.song_count) return fail(400, 'Add at least one song before publishing');
      await env.DB.prepare('UPDATE clibs SET published = 1, updated = ? WHERE id = ?').bind(now(), id).run();
      return json(200, { library: libOut(await getLib(env, id)) });
    }
    if (sub === 'order' && m === 'PUT') {
      const b = await readJson(req);
      const ids = Array.isArray(b.ids) ? b.ids.filter(isKey) : [];
      await env.DB.batch(ids.map((sid, i) => env.DB.prepare('UPDATE csongs SET pos = ? WHERE id = ? AND lib = ?').bind(i, sid, id)));
      return json(200, { ok: true });
    }
    if (sub === 'cover' && m === 'PUT') {
      const buf = await readBytes(req, LIMITS.coverBytes, 'That picture is too big');
      const type = imageType(buf);
      if (!type) return fail(400, 'Please pick a JPG, PNG or WebP picture');
      if (!(await allowed(env, device, 'upload', 80, 24 * 3600 * 1000))) return fail(429, 'Too many uploads today. Please try again tomorrow.');
      await env.MEDIA.put('cover:' + id, buf, { metadata: { type } });
      await env.DB.prepare('UPDATE clibs SET cover_v = cover_v + 1, updated = ? WHERE id = ?').bind(now(), id).run();
      return json(200, { library: libOut(await getLib(env, id)) });
    }
    if (sub === 'cover' && m === 'DELETE') {
      await env.MEDIA.delete('cover:' + id);
      await env.DB.prepare('UPDATE clibs SET cover_v = 0, updated = ? WHERE id = ?').bind(now(), id).run();
      return json(200, { library: libOut(await getLib(env, id)) });
    }
    if (sub === 'songs' && m === 'POST') {
      if (lib.song_count >= LIMITS.songsPerLibrary) return fail(409, `A library can hold up to ${LIMITS.songsPerLibrary} songs`);
      const title = text(url.searchParams.get('title'), 100);
      if (!title) return fail(400, 'The song needs a name');
      const used = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM csongs WHERE owner = ?').bind(lib.owner).first();
      const total = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM csongs').first();
      const declared = Number(req.headers.get('content-length')) || 0;
      if ((used?.n || 0) + declared > LIMITS.ownerBytes) return fail(413, `You have used your ${LIMITS.ownerBytes / MB} MB of song space. Remove a song to add more.`);
      if ((total?.n || 0) + declared > LIMITS.totalBytes) return fail(507, 'Community song space is full right now. Please try again later.');
      if (!(await allowed(env, device, 'upload', 80, 24 * 3600 * 1000))) return fail(429, 'Too many uploads today. Please try again tomorrow.');
      const buf = await readBytes(req, LIMITS.songBytes, `Songs can be up to ${LIMITS.songBytes / MB} MB`);
      const type = audioType(buf);
      if (!type) return fail(400, "That file isn't a song Neevora can play (MP3, M4A, AAC, OGG, WAV, FLAC)");
      // The real size (not the size the request claimed), and at most DEVICE_DAY_BYTES a
      // day from one device, so one person can't fill everyone's song space.
      if ((used?.n || 0) + buf.length > LIMITS.ownerBytes) return fail(413, `You have used your ${LIMITS.ownerBytes / MB} MB of song space. Remove a song to add more.`);
      if ((total?.n || 0) + buf.length > LIMITS.totalBytes) return fail(507, 'Community song space is full right now. Please try again later.');
      if (!(await withinBudget(env.DB, 'upload-bytes', device, buf.length, DEVICE_DAY_BYTES))) return fail(429, `You can upload up to ${DEVICE_DAY_BYTES / MB} MB of songs a day. Please try again tomorrow.`);
      const songId = newKey();
      const duration = Math.max(0, Math.min(3 * 3600 * 1000, Math.round(Number(url.searchParams.get('duration')) || 0)));
      await env.MEDIA.put('song:' + songId, buf, { metadata: { type } });
      const last = await env.DB.prepare('SELECT COALESCE(MAX(pos), -1) AS p FROM csongs WHERE lib = ?').bind(id).first();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO csongs (id, lib, owner, title, duration, size, type, pos, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(songId, id, lib.owner, title, duration, buf.length, type, (last?.p ?? -1) + 1, now()),
        env.DB.prepare('UPDATE clibs SET updated = ? WHERE id = ?').bind(now(), id),
      ]);
      return json(200, { song: songOut({ id: songId, title, duration, size: buf.length }) });
    }
    return fail(404, 'Unknown endpoint');
  } catch (err) {
    const status = [400, 401, 403, 404, 409, 413, 429].includes(err.status) ? err.status : 502;
    if (status === 502) console.log('[community]', parts.join('/'), err.message);
    return fail(status, status === 502 ? 'Something went wrong. Please try again.' : err.message || 'Something went wrong');
  }
}

// The owner's sheet of everything published (with reports), for moderation.
export async function communitySheets(env, name, csv, stamp) {
  if (name === 'community.csv') {
    const { results } = await env.DB.prepare(
      `${LIB_SELECT.replace('FROM clibs l', ', (SELECT COALESCE(SUM(size),0) FROM csongs s WHERE s.lib = l.id) AS bytes FROM clibs l')} ORDER BY l.created`,
    ).all();
    return csv([
      ['Library', 'Artist', 'Genre', 'Songs', 'Minutes', 'MB', 'Published', 'Created', 'Updated', 'Library ID', 'Owner'],
      ...results.map((l) => [l.name, l.artist, l.genre, l.song_count, Math.round(l.total_ms / 60000), (l.bytes / MB).toFixed(1), l.published ? 'yes' : 'draft', stamp(l.created), stamp(l.updated), l.id, l.owner.slice(0, 8)]),
    ]);
  }
  if (name === 'reports.csv') {
    const { results } = await env.DB.prepare(
      'SELECT r.*, l.name AS lib_name, l.artist, s.title FROM creports r LEFT JOIN clibs l ON l.id = r.lib LEFT JOIN csongs s ON s.id = r.song ORDER BY r.at',
    ).all();
    return csv([
      ['Reported', 'Reason', 'Message', 'Library', 'Artist', 'Song', 'Library ID', 'Song ID'],
      ...results.map((r) => [stamp(r.at), r.reason, r.message, r.lib_name || '(deleted)', r.artist, r.title, r.lib, r.song]),
    ]);
  }
  return null;
}
