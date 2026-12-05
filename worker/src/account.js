// Sign-in accounts (Google or email, through Firebase Authentication, free plan).
// The app signs in with Firebase and sends its ID token here. The token is
// checked with Google's public keys, and the account is tied to one Neevora
// profile, so signing in on a new phone brings back the same profile.
//
//   POST /account { idToken, viewer? }   -> { viewer } or { viewer: null, name }
//     viewer: { id, name, age, joined }: the profile to tie to a new account

import { isOwnerAccount } from './channels.js';

const PROJECT_ID = 'neevora-80586';
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const isId = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);

let keyCache = { keys: null, until: 0 };
async function googleKeys() {
  if (keyCache.keys && Date.now() < keyCache.until) return keyCache.keys;
  const res = await fetch(KEYS_URL);
  if (!res.ok) throw Object.assign(new Error("Couldn't check the sign-in right now. Please try again."), { status: 502 });
  const { keys } = await res.json();
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') || '')?.[1]) || 3600;
  keyCache = { keys, until: Date.now() + maxAge * 1000 };
  return keys;
}

const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const part = (s) => JSON.parse(new TextDecoder().decode(b64url(s)));

// Checks a Firebase ID token; returns its claims (sub = the account's ID).
export async function verifyIdToken(token) {
  const bad = (why) => Object.assign(new Error('Please sign in again (' + why + ')'), { status: 401 });
  const bits = typeof token === 'string' ? token.split('.') : [];
  if (bits.length !== 3) throw bad('no sign-in');
  let head, claims;
  try {
    head = part(bits[0]);
    claims = part(bits[1]);
  } catch {
    throw bad('unreadable');
  }
  if (head.alg !== 'RS256') throw bad('wrong kind');
  const jwk = (await googleKeys()).find((k) => k.kid === head.kid);
  if (!jwk) throw bad('unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(bits[2]), new TextEncoder().encode(bits[0] + '.' + bits[1]));
  if (!ok) throw bad('signature');
  const t = Math.floor(Date.now() / 1000);
  if (claims.aud !== PROJECT_ID || claims.iss !== 'https://securetoken.google.com/' + PROJECT_ID) throw bad('other app');
  if (!(claims.exp > t - 60) || !(claims.iat < t + 300) || !claims.sub) throw bad('expired');
  return claims;
}

// Google accounts are always confirmed; email + password ones after the emailed link.
export const emailConfirmed = (claims) => claims?.firebase?.sign_in_provider !== 'password' || claims.email_verified === true;

function cleanViewer(v) {
  const name = String(v?.name || '').trim().slice(0, 60);
  const age = Number(v?.age);
  if (!isId(v?.id) || !name || !Number.isInteger(age) || age < 5 || age > 120) return null;
  const joined = /^\d{4}-\d{2}-\d{2}T/.test(v.joined || '') ? v.joined : new Date().toISOString();
  return { id: v.id, name, age, joined };
}

// The app (its own origin) and the website both call this.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

export async function account(req, env) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  const fail = (status, error) => json(status, { error });
  try {
    return await handleAccount(req, env, json, fail);
  } catch (e) {
    const status = [400, 401, 403, 409, 429].includes(e.status) ? e.status : 502;
    if (status === 502) console.log('[neevora] account', e.message);
    return fail(status, e.message || 'Something went wrong');
  }
}

async function handleAccount(req, env, json, fail) {
  if (req.method !== 'POST') return fail(405, 'Use POST');
  const body = await req.json().catch(() => ({}));
  const c = await verifyIdToken(body.idToken);
  const provider = c.firebase?.sign_in_provider || '';
  const email = String(c.email || '').slice(0, 200);
  // Email accounts work only once the address is confirmed (the link Firebase
  // emails), so nobody can make lots of accounts from made-up addresses.
  if (!emailConfirmed(c)) return json(403, { error: 'Please confirm your email first: open the link we emailed you.', needsVerify: true });

  const now = new Date().toISOString();
  const linked = await env.DB.prepare('SELECT viewer FROM accounts WHERE uid = ?').bind(c.sub).first();
  if (linked) {
    const v = await env.DB.prepare('SELECT id, name, age, joined FROM viewers WHERE id = ?').bind(linked.viewer).first();
    if (v) {
      await env.DB.prepare('UPDATE accounts SET email = ?, provider = ?, last_seen = ? WHERE uid = ?').bind(email, provider, now, c.sub).run();
      return json(200, { viewer: v, email, owner: isOwnerAccount(env, c) });
    }
    // The profile was deleted: the account starts again.
    await env.DB.prepare('DELETE FROM accounts WHERE uid = ?').bind(c.sub).run();
  }

  const v = cleanViewer(body.viewer);
  if (!v) return json(200, { viewer: null, email, name: String(c.name || '').slice(0, 60), owner: isOwnerAccount(env, c) });
  const taken = await env.DB.prepare('SELECT uid FROM accounts WHERE viewer = ?').bind(v.id).first();
  if (taken && taken.uid !== c.sub) return fail(409, 'This profile already belongs to another account');
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO viewers (id, name, age, joined, last_seen) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, age = excluded.age, last_seen = excluded.last_seen`,
      ).bind(v.id, v.name, v.age, v.joined, now),
      env.DB.prepare('INSERT INTO accounts (uid, viewer, email, provider, created, last_seen) VALUES (?, ?, ?, ?, ?, ?)').bind(c.sub, v.id, email, provider, now, now),
    ]);
  } catch (e) {
    // Another account took this profile at the same moment (schema.sql: one account per profile).
    if (/UNIQUE/i.test(e.message || '')) return fail(409, 'This profile already belongs to another account');
    throw e;
  }
  return json(200, { viewer: v, email, owner: isOwnerAccount(env, c) });
}
