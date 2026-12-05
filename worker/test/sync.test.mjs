// Tests for Neevora Anywhere (worker/src/sync.js), run with: node worker/test/sync.test.mjs
// Uses Node's built-in SQLite as a stand-in for D1, and signs its own test
// tokens with a throwaway key served in place of Google's (so the real token
// check runs end to end). Nothing here talks to the internet or the real cloud.
import { DatabaseSync } from 'node:sqlite';
import { webcrypto as crypto } from 'node:crypto';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { sync } from '../src/sync.js';

/* ---------- A small D1 look-alike ---------- */
const db = new DatabaseSync(':memory:');
db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
});
const env = { DB: { prepare: (sql) => stmt(sql) } };
const allowed = async () => true;

/* ---------- Test tokens, signed with our own key ---------- */
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
globalThis.fetch = async (url) => {
  if (String(url).includes('securetoken@system.gserviceaccount.com')) return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'max-age=3600' } });
  throw new Error('No internet in tests: ' + url);
};
const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function token(sub, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'test-key', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ aud: 'neevora-80586', iss: 'https://securetoken.google.com/neevora-80586', sub, iat: now, exp: now + 3600, ...extra }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(head + '.' + body));
  return head + '.' + body + '.' + b64u(sig);
}

const call = async (action, body) => {
  const res = await sync(new Request('https://x/sync/' + action, { method: 'POST', body: JSON.stringify(body) }), env, ['sync', action], allowed);
  return { status: res.status, body: await res.json() };
};

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log('  ✓', name);
};

const alice = await token('alice-uid');
const bob = await token('bob-uid');

await test('refuses requests without a valid sign-in', async () => {
  assert.equal((await call('pull', { idToken: 'nope', have: {} })).status, 401);
  const forged = alice.slice(0, -4) + 'AAAA';
  assert.equal((await call('pull', { idToken: forged, have: {} })).status, 401);
  const otherApp = await token('x', { aud: 'some-other-project' });
  assert.equal((await call('pull', { idToken: otherApp, have: {} })).status, 401);
});

await test('first save, then pull on another device', async () => {
  const r = await call('push', { idToken: alice, kind: 'library', base: 0, data: { liked: [{ t: { id: '1', title: 'A' }, at: 10 }], likedGone: {}, playlists: [], plGone: {} } });
  assert.equal(r.status, 200);
  assert.equal(r.body.version, 1);
  const p = await call('pull', { idToken: alice, have: {} });
  assert.equal(p.body.rows.library.version, 1);
  assert.equal(p.body.rows.library.data.liked[0].t.id, '1');
  const none = await call('pull', { idToken: alice, have: { library: 1 } });
  assert.deepEqual(none.body.rows, {});
});

await test("one listener can't see another's data", async () => {
  const p = await call('pull', { idToken: bob, have: {} });
  assert.deepEqual(p.body.rows, {});
});

await test('a save based on an old version is refused with the newer copy (conflict)', async () => {
  const ok = await call('push', { idToken: alice, kind: 'library', base: 1, data: { liked: [{ t: { id: '2', title: 'B' }, at: 20 }], likedGone: {}, playlists: [], plGone: {} } });
  assert.equal(ok.body.version, 2);
  const stale = await call('push', { idToken: alice, kind: 'library', base: 1, data: { liked: [], likedGone: {}, playlists: [], plGone: {} } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.row.version, 2);
  assert.equal(stale.body.row.data.liked[0].t.id, '2');
});

await test('unknown kinds and oversized data are refused', async () => {
  assert.equal((await call('push', { idToken: alice, kind: 'vault', base: 0, data: {} })).status, 400);
  const big = { blob: 'x'.repeat(950 * 1024) };
  assert.equal((await call('push', { idToken: alice, kind: 'prefs', base: 0, data: big })).status, 413);
});

await test('export and delete remove only that listener’s data', async () => {
  await call('push', { idToken: bob, kind: 'prefs', base: 0, data: { at: 1, values: { discovery: 80 } } });
  const ex = await call('export', { idToken: alice });
  assert.ok(ex.body.rows.library);
  assert.equal((await call('delete', { idToken: alice })).status, 200);
  assert.deepEqual((await call('pull', { idToken: alice, have: {} })).body.rows, {});
  assert.equal((await call('pull', { idToken: bob, have: {} })).body.rows.prefs.data.values.discovery, 80);
});

await test("one account's data together can't pass 3 MB", async () => {
  const carol = await token('carol-uid');
  const chunk = { blob: 'x'.repeat(850 * 1024) };
  for (const kind of ['library', 'prefs', 'hidden']) assert.equal((await call('push', { idToken: carol, kind, base: 0, data: chunk })).status, 200);
  // A fourth big kind would pass 3 MB in all.
  assert.equal((await call('push', { idToken: carol, kind: 'journeys', base: 0, data: chunk })).status, 413);
  // Replacing a kind that's already there is measured without its old copy.
  assert.equal((await call('push', { idToken: carol, kind: 'library', base: 1, data: chunk })).status, 200);
  await call('delete', { idToken: carol });
});

await test('one network starts syncing for only a few new accounts a day', async () => {
  let n = 0;
  const limited = async (env2, device, kind) => (kind === 'sync-new-account' ? ++n <= 5 : true);
  const push = async (sub) =>
    sync(new Request('https://x/sync/push', { method: 'POST', body: JSON.stringify({ idToken: await token(sub), kind: 'prefs', base: 0, data: { at: 1 } }) }), env, ['sync', 'push'], limited, 'net1');
  for (let i = 0; i < 5; i++) assert.equal((await push('new-' + i)).status, 200);
  assert.equal((await push('new-5')).status, 429);
  // An account that already syncs isn't affected.
  assert.equal((await call('push', { idToken: bob, kind: 'library', base: 0, data: { liked: [] } })).status, 200);
});

await test('email accounts sync only once the address is confirmed', async () => {
  const unconfirmed = await token('dave-uid', { email: 'dave@example.com', email_verified: false, firebase: { sign_in_provider: 'password' } });
  assert.equal((await call('pull', { idToken: unconfirmed, have: {} })).status, 403);
  const confirmed = await token('dave-uid', { email: 'dave@example.com', email_verified: true, firebase: { sign_in_provider: 'password' } });
  assert.equal((await call('pull', { idToken: confirmed, have: {} })).status, 200);
  const google = await token('erin-uid', { email: 'erin@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } });
  assert.equal((await call('pull', { idToken: google, have: {} })).status, 200);
});

console.log(`\n  ${passed} sync tests passed\n`);
