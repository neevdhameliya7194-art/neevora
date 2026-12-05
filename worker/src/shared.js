// Shared (collaborative) playlists: a listener shares a playlist by link or QR
// code, and everyone who has the "add songs" link can add and remove songs.
// Only song details are kept (title, artist, artwork ...), never audio files:
// each phone plays the songs from their usual sources. Free D1 database.
//
//   POST   /shared                        new {name, by, tracks[]} -> {id, owner, key, playlist}
//   GET    /shared/:id                    the playlist (anyone with the link)
//   POST   /shared/:id/songs              {track, by}            (X-Edit-Key: key or owner)
//   DELETE /shared/:id/songs/:songId                             (X-Edit-Key)
//   PATCH  /shared/:id                    {name}                 (X-Edit-Key: owner)
//   DELETE /shared/:id                                           (X-Edit-Key: owner)
//   GET    /join/:id?k=key                opens the website or the app on it
import { SONG_ID, clean } from '../../core/taste.js';

export const SHARED_LIMITS = { songs: 300, perDevicePerHour: 10, editsPerHour: 200 };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Edit-Key',
  'Access-Control-Max-Age': '86400',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (status, error) => json(status, { error });
const now = () => new Date().toISOString();
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const isId = (s) => typeof s === 'string' && /^[a-f0-9]{10}$/.test(s);
const isKey = (s) => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s);
async function hash(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('neevora-shared:' + s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Song details only. Files on someone's own device ("up:", "loc:") can't be shared.
const SAFE_ART = /^https:\/\/[^\s"'<>]{1,500}$/;
export function sharedTrack(t) {
  const id = String(t?.id || '');
  if (!SONG_ID.test(id) || /^(up|loc):/.test(id)) return null;
  const art = SAFE_ART.test(t.artwork || '') && !/^https:\/\/localhost\//.test(t.artwork) ? t.artwork : null;
  return {
    id,
    title: clean(t.title, 200) || 'Untitled song',
    artist: clean(t.artist, 200),
    artistId: /^\d+$/.test(String(t.artistId || '')) ? String(t.artistId) : null,
    album: clean(t.album, 200),
    albumId: /^\d+$/.test(String(t.albumId || '')) ? String(t.albumId) : null,
    artwork: art,
    duration: Math.max(0, Math.min(3 * 3600 * 1000, Number(t.duration) || 0)),
    preview: /^https:\/\/audio-ssl\.itunes\.apple\.com\/[^\s"'<>]{1,400}$/i.test(t.preview || '') ? t.preview : null,
    videoId: id.startsWith('yt:') ? id.slice(3) : undefined,
    // A podcast episode's file (core/podcasts.js): it has no other way to be found again.
    src: id.startsWith('pod:') && SAFE_ART.test(t.src || '') ? t.src : undefined,
    explicit: Boolean(t.explicit),
    genre: clean(t.genre, 60),
    year: /^\d{4}$/.test(String(t.year || '')) ? String(t.year) : '',
  };
}

async function load(env, id) {
  const pl = await env.DB.prepare('SELECT * FROM splaylists WHERE id = ?').bind(id).first();
  if (!pl) return null;
  const { results } = await env.DB.prepare('SELECT sid, track, by, added FROM ssongs WHERE pl = ? ORDER BY pos').bind(id).all();
  return {
    id,
    name: pl.name,
    created: pl.created,
    updated: pl.updated,
    version: pl.version,
    tracks: results.map((r) => ({ ...JSON.parse(r.track), addedBy: r.by || '', added: r.added })),
  };
}

const touch = (env, id) => env.DB.prepare('UPDATE splaylists SET updated = ?, version = version + 1 WHERE id = ?').bind(now(), id);

// Which key was sent: 'owner', 'edit' or null.
async function role(env, id, req) {
  const k = req.headers.get('x-edit-key') || '';
  if (!isKey(k)) return null;
  const pl = await env.DB.prepare('SELECT owner, edit FROM splaylists WHERE id = ?').bind(id).first();
  if (!pl) return null;
  const h = await hash(k);
  return h === pl.owner ? 'owner' : h === pl.edit ? 'edit' : null;
}

async function readJson(req) {
  const t = await req.text();
  if (t.length > 200000) throw Object.assign(new Error('Too much at once'), { status: 413 });
  try {
    return t ? JSON.parse(t) : {};
  } catch {
    throw Object.assign(new Error('Bad request'), { status: 400 });
  }
}

export async function shared(req, env, parts, allowed, device) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    const m = req.method;
    const id = parts[1];

    if (!id && m === 'POST') {
      if (!(await allowed(env, device, 'shared-new', SHARED_LIMITS.perDevicePerHour, 3600 * 1000))) return fail(429, 'You have shared a lot of playlists just now. Please try again later.');
      const b = await readJson(req);
      const name = clean(b.name, 80) || 'Shared playlist';
      const by = clean(b.by, 40);
      const tracks = (Array.isArray(b.tracks) ? b.tracks : []).map(sharedTrack).filter(Boolean).slice(0, SHARED_LIMITS.songs);
      const pid = hex(5);
      const owner = hex(16);
      const key = hex(16);
      const at = now();
      const seen = new Set();
      const rows = tracks.filter((t) => (seen.has(t.id) ? false : seen.add(t.id)));
      await env.DB.batch([
        env.DB.prepare('INSERT INTO splaylists (id, name, owner, edit, created, updated, version) VALUES (?, ?, ?, ?, ?, ?, 1)').bind(pid, name, await hash(owner), await hash(key), at, at),
        ...rows.map((t, i) => env.DB.prepare('INSERT INTO ssongs (pl, sid, pos, track, by, added) VALUES (?, ?, ?, ?, ?, ?)').bind(pid, t.id, i, JSON.stringify(t), by, at)),
      ]);
      return json(201, { id: pid, owner, key, playlist: await load(env, pid) });
    }

    if (!isId(id)) return fail(404, 'Shared playlist not found');

    if (parts.length === 2 && m === 'GET') {
      const pl = await load(env, id);
      return pl ? json(200, pl) : fail(404, 'This shared playlist no longer exists');
    }

    const who = await role(env, id, req);
    if (!who) return fail(403, "This link doesn't let you change the playlist");
    if (!(await allowed(env, device, 'shared-edit', SHARED_LIMITS.editsPerHour, 3600 * 1000))) return fail(429, 'Too many changes too quickly. Please wait a little.');

    if (parts[2] === 'songs' && !parts[3] && m === 'POST') {
      const b = await readJson(req);
      const t = sharedTrack(b.track);
      if (!t) return fail(400, "Songs stored on someone's own device can't be shared");
      const count = await env.DB.prepare('SELECT COUNT(*) AS n, MAX(pos) AS p FROM ssongs WHERE pl = ?').bind(id).first();
      if ((count?.n || 0) >= SHARED_LIMITS.songs) return fail(400, `A shared playlist holds up to ${SHARED_LIMITS.songs} songs`);
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO ssongs (pl, sid, pos, track, by, added) VALUES (?, ?, ?, ?, ?, ?)').bind(id, t.id, (count?.p ?? -1) + 1, JSON.stringify(t), clean(b.by, 40), now()),
        touch(env, id),
      ]);
      return json(200, await load(env, id));
    }
    if (parts[2] === 'songs' && parts[3] && m === 'DELETE') {
      const sid = decodeURIComponent(parts[3]);
      if (!SONG_ID.test(sid)) return fail(400, 'Bad song');
      await env.DB.batch([env.DB.prepare('DELETE FROM ssongs WHERE pl = ? AND sid = ?').bind(id, sid), touch(env, id)]);
      return json(200, await load(env, id));
    }
    if (parts.length === 2 && m === 'PATCH') {
      if (who !== 'owner') return fail(403, 'Only the person who shared it can rename it');
      const b = await readJson(req);
      const name = clean(b.name, 80);
      if (!name) return fail(400, 'Please give it a name');
      await env.DB.batch([env.DB.prepare('UPDATE splaylists SET name = ? WHERE id = ?').bind(name, id), touch(env, id)]);
      return json(200, await load(env, id));
    }
    if (parts.length === 2 && m === 'DELETE') {
      if (who !== 'owner') return fail(403, 'Only the person who shared it can delete it');
      await env.DB.batch([env.DB.prepare('DELETE FROM ssongs WHERE pl = ?').bind(id), env.DB.prepare('DELETE FROM splaylists WHERE id = ?').bind(id)]);
      return json(200, { ok: true });
    }
    return fail(405, 'Not allowed');
  } catch (err) {
    const status = [400, 403, 404, 413, 429].includes(err.status) ? err.status : 502;
    if (status === 502) console.log('[neevora shared]', err.message);
    return fail(status, status === 502 ? 'Shared playlists are unavailable right now' : err.message);
  }
}

// A shared-playlist link from a QR code or a message: open it in Neevora.
// (With the Android app installed, Android opens the app instead of this page.)
export function joinRedirect(url, parts) {
  const id = parts[1];
  const k = url.searchParams.get('k') || '';
  if (!isId(id)) return Response.redirect(url.origin + '/', 302);
  return Response.redirect(`${url.origin}/#/join/${id}${isKey(k) ? '/' + k : ''}`, 302);
}
