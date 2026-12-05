// Neevora Anywhere: the listener's own data, kept in step across their devices.
// Only for signed-in listeners: every request carries their Firebase ID token,
// checked with Google's keys (account.js), and rows are keyed by that account,
// so one listener can never read or change another's data.
//
// Each kind of data is one row with a version number. A device sends the
// version its change was based on; if another device saved in between, the
// save is refused (409) with the newer copy, the device merges and tries again.
//
//   POST /sync/pull   { idToken, have: { kind: version } }  -> { rows: { kind: { data, version, updated } } }
//   POST /sync/push   { idToken, kind, base, data }          -> { version } | 409 { row }
//   POST /sync/export { idToken }                            -> { rows }   (everything, for "download my data")
//   POST /sync/delete { idToken }                            -> { ok }     (removes it all from the cloud)
//
// Song audio is never stored here: only lists of songs, settings and notes.
import { emailConfirmed, verifyIdToken } from './account.js';

export const KINDS = ['library', 'prefs', 'hidden', 'journeys', 'capsules', 'smart', 'passport', 'position'];
const MAX_BYTES = 900 * 1024; // per kind (D1 rows can't be much bigger)
const MAX_ACCOUNT_BYTES = 3 * 1024 * 1024; // all kinds of one account together

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

export async function sync(req, env, parts, allowed, device) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  try {
    if (req.method !== 'POST') return json(405, { error: 'Use POST' });
    const text = await req.text();
    if (text.length > MAX_BYTES + 4096) return json(413, { error: 'Too much data in one go' });
    let body;
    try {
      body = JSON.parse(text || '{}');
    } catch {
      return json(400, { error: 'Bad request' });
    }
    const claims = await verifyIdToken(body.idToken);
    const uid = claims.sub;
    if (!emailConfirmed(claims)) return json(403, { error: 'Please confirm your email first: open the link we emailed you.' });
    // Per account: generous for normal use, stops runaway loops.
    if (!(await allowed(env, 'sync:' + uid, 'sync', 240, 3600 * 1000))) return json(429, { error: 'Syncing too often. It will try again shortly.' });
    const action = parts[1];

    if (action === 'pull' || action === 'export') {
      const have = action === 'pull' && body.have && typeof body.have === 'object' ? body.have : {};
      const { results } = await env.DB.prepare('SELECT kind, data, version, updated FROM sync WHERE uid = ?').bind(uid).all();
      const rows = {};
      for (const r of results) {
        if (!KINDS.includes(r.kind)) continue;
        if (action === 'pull' && Number(have[r.kind]) >= r.version) continue;
        rows[r.kind] = { data: JSON.parse(r.data), version: r.version, updated: r.updated };
      }
      return json(200, { rows });
    }

    if (action === 'push') {
      const kind = String(body.kind || '');
      if (!KINDS.includes(kind)) return json(400, { error: 'Unknown kind of data' });
      if (body.data == null || typeof body.data !== 'object') return json(400, { error: 'Missing data' });
      const data = JSON.stringify(body.data);
      if (data.length > MAX_BYTES) return json(413, { error: 'This is too big to sync. Try removing some songs.' });
      // All of one account's data together stays small, so made-up accounts
      // can't fill the free database; and one network starts syncing for only
      // a few new accounts a day.
      const { results: sizes } = await env.DB.prepare('SELECT kind, length(data) AS n FROM sync WHERE uid = ?').bind(uid).all();
      const others = sizes.filter((r) => r.kind !== kind).reduce((t, r) => t + r.n, 0);
      if (others + data.length > MAX_ACCOUNT_BYTES) return json(413, { error: 'Your synced data is too big. Try removing some songs or playlists.' });
      if (!sizes.length && !(await allowed(env, device, 'sync-new-account', 5, 24 * 3600 * 1000))) return json(429, { error: 'Too many new accounts syncing from here today. Please try again tomorrow.' });
      const base = Number(body.base) || 0;
      const now = Date.now();
      // Saves only if nobody saved since `base` (version 0 = the first save).
      const res = base
        ? await env.DB.prepare('UPDATE sync SET data = ?, version = version + 1, updated = ? WHERE uid = ? AND kind = ? AND version = ?').bind(data, now, uid, kind, base).run()
        : await env.DB.prepare('INSERT INTO sync (uid, kind, data, version, updated) VALUES (?, ?, ?, 1, ?) ON CONFLICT(uid, kind) DO NOTHING').bind(uid, kind, data, now).run();
      if (!res.meta?.changes) {
        const row = await env.DB.prepare('SELECT data, version, updated FROM sync WHERE uid = ? AND kind = ?').bind(uid, kind).first();
        return json(409, { error: 'Changed on another device', row: row ? { data: JSON.parse(row.data), version: row.version, updated: row.updated } : null });
      }
      return json(200, { version: base + 1, updated: now });
    }

    if (action === 'delete') {
      await env.DB.prepare('DELETE FROM sync WHERE uid = ?').bind(uid).run();
      return json(200, { ok: true });
    }
    return json(404, { error: 'Not found' });
  } catch (e) {
    const status = [400, 401, 403, 409, 413, 429].includes(e.status) ? e.status : 502;
    if (status === 502) console.log('[neevora] sync', e.message);
    return json(status, { error: e.message || 'Something went wrong' });
  }
}
