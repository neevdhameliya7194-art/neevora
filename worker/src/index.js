// Neevora's free cloud helper (Cloudflare Worker + D1 database).
// The Android app does almost everything on the phone. It comes here only for:
//   GET  /yt?id&title&artist&duration&prefer   full-length YouTube match (needs the secret key)
//   GET  /ytplaylists?category|q, /ytplaylist/:id   ready-made YouTube playlists
//   GET  /ytvideos?ids=a,b,c   songs for a list of videos (YouTube Mixes)
//   GET  /yttalks?category, /ytepisodes?q&length   Podcasts & talks from YouTube (core/talks.js)
//   GET  /podcast/feed?url[&id]                  an open podcast's RSS feed, read for the website (podcasts.js)
//   POST /viewers {id,name,age,joined}           the owner's viewer sheet
//   DELETE /viewers/:id                          a viewer deleting their profile
//   POST /plays {viewer, play}                   the owner's plays sheet
//   POST /feedback {...}                         the owner's feedback sheet
//   GET  /sheets/viewers.csv|plays.csv|feedback.csv|community.csv|reports.csv   the sheets, for the owner (ADMIN_TOKEN)
//   /community/...                               listeners' published song libraries (see community.js)
//   POST /account {idToken, viewer?}             Google/email sign-in tied to a profile (see account.js)
//   POST /sync/(pull|push|export|delete)         Neevora Anywhere: a listener's data across devices (sync.js)
//   GET  /board?period=…, POST /board/me          the listening leaderboard (board.js)
import { createYouTube } from '../../core/youtube.js';
import { createPlaylists, PLAYLIST_CATEGORIES } from '../../core/ytplaylists.js';
import { clean, playRecord, validateProfile } from '../../core/taste.js';
import { community, communitySheets } from './community.js';
import { joinRedirect, shared } from './shared.js';
import { account } from './account.js';
import { sync } from './sync.js';
import { apkDownload } from './apk.js';
import { syncAll } from './channels.js';
import { together, TogetherRoom } from './together.js';
import { ai } from './ai.js';
import { board, forget as forgetBoard } from './board.js';
import { createTalks, TALK_CATEGORIES } from '../../core/talks.js';
import { podcastFeed } from './podcasts.js';
import { verifyIdToken } from './account.js';
import { bearer, budgetSpend, budgetUsed, sameSecret } from './guard.js';

// The Durable Object behind each Listen together room.
export { TogetherRoom };

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (status, error) => json(status, { error });
const isId = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const now = () => new Date().toISOString();

// YouTube answers kept in the database (each song is looked up once).
function d1Cache(db, prefix) {
  return {
    async get(k) {
      const row = await db.prepare('SELECT v FROM cache WHERE k = ?').bind(prefix + k).first();
      return row ? JSON.parse(row.v) : undefined;
    },
    async set(k, v) {
      await db.prepare('INSERT OR REPLACE INTO cache (k, v, t) VALUES (?, ?, ?)').bind(prefix + k, JSON.stringify(v), Date.now()).run();
    },
  };
}

// YouTube's free quota: 10,000 units a day, reset at midnight Pacific time.
// Neevora stops at 9,500 so a few lookups are always left, and stops at once
// for the day when Google says the quota is used up. (Never a paid upgrade.)
const QUOTA_LIMIT = 9500;
const quotaDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
function quotaMeter(db) {
  // A database problem must never stop music: the count is then skipped.
  const safe = (fn, fallback) => fn().catch((e) => (console.log('[neevora quota]', e.message), fallback));
  return {
    allow: (cost) =>
      safe(async () => {
        const r = await db.prepare('SELECT units, exhausted FROM quota WHERE day = ?').bind(quotaDay()).first();
        return !r || (!r.exhausted && r.units + cost <= QUOTA_LIMIT);
      }, true),
    spend: (cost) => safe(() => db.prepare('INSERT INTO quota (day, units) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET units = units + excluded.units').bind(quotaDay(), cost).run(), null),
    exhausted: () => safe(() => db.prepare('INSERT INTO quota (day, units, exhausted) VALUES (?, 0, 1) ON CONFLICT(day) DO UPDATE SET exhausted = 1').bind(quotaDay()).run(), null),
    today: () => safe(() => db.prepare('SELECT units, exhausted FROM quota WHERE day = ?').bind(quotaDay()).first(), null),
  };
}

// One device can't use up the whole day's YouTube quota for everyone: each
// device gets a share (about 20 new songs or searches a day; songs already
// matched cost nothing). After that its songs play as previews until tomorrow.
const DEVICE_YT_UNITS = 2000;
function deviceMeter(db, device) {
  const all = quotaMeter(db);
  const safe = (p, fallback) => p.catch((e) => (console.log('[neevora budget]', e.message), fallback));
  return {
    ...all,
    allow: async (cost) => (await safe(budgetUsed(db, 'yt', device), 0)) + cost <= DEVICE_YT_UNITS && (await all.allow(cost)),
    spend: async (cost) => {
      await all.spend(cost);
      await safe(budgetSpend(db, 'yt', device, cost), null);
    },
  };
}

// A device's address, hashed (the address itself is never stored). An IPv6
// address counts by its first half (/64): one home or server gets billions of
// addresses in its /64, so counting full addresses would let it dodge limits.
export function ipv6Net(ip) {
  const [head, tail = ''] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return full.slice(0, 4).map((x) => x.toLowerCase().replace(/^0+(?=.)/, '') || '0').join(':') + '::/64';
}
async function who(req) {
  let ip = req.headers.get('cf-connecting-ip') || 'local';
  if (ip.includes(':') && !ip.includes('.')) ip = ipv6Net(ip);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('neevora:' + ip));
  return [...new Uint8Array(bytes)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// At most `max` requests of a kind per device in `windowMs`.
async function allowed(env, device, kind, max, windowMs) {
  const since = Date.now() - windowMs;
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM hits WHERE who = ? AND kind = ? AND at > ?').bind(device, kind, since).first();
  if ((row?.n || 0) >= max) return false;
  await env.DB.prepare('INSERT INTO hits (who, kind, at) VALUES (?, ?, ?)').bind(device, kind, Date.now()).run();
  // Now and then, forget old counts.
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM hits WHERE at < ?').bind(Date.now() - 2 * 24 * 3600 * 1000).run();
  return true;
}

// Cloudflare's rate limiter (wrangler.toml). If it's missing or has a problem,
// requests go on: the per-feature limits below still apply.
async function underLimit(limiter, device) {
  if (!limiter) return true;
  try {
    return (await limiter.limit({ key: device })).success;
  } catch {
    return true;
  }
}

async function knownViewer(env, id) {
  if (!isId(id)) return false;
  return Boolean(await env.DB.prepare('SELECT 1 FROM viewers WHERE id = ?').bind(id).first());
}

/* ---------- Sheets (CSV, opens in Excel / Google Sheets) ---------- */
function cell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // never run as a formula
  return '"' + s.replace(/"/g, '""') + '"';
}
const csv = (rows) => '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
const stamp = (iso) => String(iso || '').replace('T', ' ').slice(0, 16) + (iso ? ' UTC' : '');

async function sheet(env, name) {
  if (name === 'viewers.csv') {
    const { results } = await env.DB.prepare(
      `SELECT v.*, COUNT(p.id) AS plays, COALESCE(SUM(p.seconds), 0) AS secs,
         (SELECT a.email FROM accounts a WHERE a.viewer = v.id LIMIT 1) AS email,
         (SELECT a.provider FROM accounts a WHERE a.viewer = v.id LIMIT 1) AS provider
       FROM viewers v LEFT JOIN plays p ON p.viewer = v.id GROUP BY v.id ORDER BY v.joined`,
    ).all();
    const how = (p) => (p === 'google.com' ? 'Google' : p === 'password' ? 'Email' : p ? p : 'No account');
    return csv([
      ['Name', 'Age', 'Email', 'Signs in with', 'Joined', 'Last seen', 'Songs played', 'Minutes listened', 'Viewer ID'],
      ...results.map((v) => [v.name, v.age, v.email || '', how(v.provider), stamp(v.joined), stamp(v.last_seen), v.plays, Math.round(v.secs / 60), v.id.slice(0, 8)]),
    ]);
  }
  if (name === 'plays.csv') {
    const { results } = await env.DB.prepare(
      `SELECT p.*, v.name, v.age FROM plays p LEFT JOIN viewers v ON v.id = p.viewer ORDER BY p.at`,
    ).all();
    return csv([
      ['Played at', 'Viewer', 'Age', 'Song', 'Artist', 'Album', 'Seconds', 'Viewer ID'],
      ...results.map((p) => [stamp(p.at), p.name, p.age, p.title, p.artist, p.album, p.seconds, p.viewer.slice(0, 8)]),
    ]);
  }
  if (name === 'feedback.csv') {
    const KINDS = { idea: 'Idea', bug: 'Problem', love: 'Love it', other: 'Other' };
    const { results } = await env.DB.prepare('SELECT * FROM feedback ORDER BY at').all();
    return csv([
      ['Sent', 'Rating', 'Type', 'Message', 'Viewer', 'Age', 'Viewer ID', 'Screen'],
      ...results.map((f) => [stamp(f.at), f.rating ?? '', KINDS[f.kind] || f.kind, f.message, f.name, f.age ?? '', f.viewer, f.screen]),
    ]);
  }
  return null;
}

const RELAY_HOSTS = /^(itunes\.apple\.com|rss\.marketingtools\.apple\.com|api\.deezer\.com|en\.wikipedia\.org|lrclib\.net|api\.audius\.co)$/;
async function relay(req, q) {
  if (req.method !== 'GET') return fail(405, 'Only reading is allowed');
  let target;
  try {
    target = new URL(q.get('url') || '');
  } catch {
    return fail(400, 'Bad address');
  }
  const allowedSite = (u) => u.protocol === 'https:' && RELAY_HOSTS.test(u.hostname) && u.href.length <= 2000;
  if (!allowedSite(target)) return fail(403, 'Site not allowed');
  let headers = {};
  try {
    headers = JSON.parse(req.headers.get('x-relay-headers') || '{}');
  } catch {
    headers = {};
  }
  const safe = {};
  for (const [k, v] of Object.entries(headers)) if (/^(accept|accept-language|user-agent|lrclib-client|x-user-agent)$/i.test(k)) safe[k] = String(v).slice(0, 200);
  // Redirects are followed by hand, so every hop must also be one of the allowed sites.
  let r;
  for (let hop = 0; ; hop++) {
    r = await fetch(target, { headers: safe, redirect: 'manual' });
    if (r.status < 300 || r.status > 399 || !r.headers.get('location')) break;
    if (hop >= 3) return fail(502, 'Too many redirects');
    target = new URL(r.headers.get('location'), target);
    if (!allowedSite(target)) return fail(403, 'Site not allowed');
  }
  // Data only: anything that isn't JSON, a picture or audio is passed on as plain
  // text, so a web page or script from another site can never run as Neevora's
  // (iTunes, for one, labels its JSON "text/javascript"; reading it is unchanged).
  const sent = r.headers.get('content-type') || '';
  const type = /^(application\/json|image\/(jpeg|png|webp|gif)|audio\/)/i.test(sent) ? sent : 'text/plain; charset=utf-8';
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

// Is this request from the account that owns the profile? A profile with no
// sign-in account (from before sign-in was needed) has only its private ID.
async function ownsProfile(env, req, id, b) {
  const { results } = await env.DB.prepare('SELECT uid FROM accounts WHERE viewer = ?').bind(id).all();
  if (!results?.length) return true;
  const claims = await verifyIdToken(b?.idToken || bearer(req));
  return results.some((a) => a.uid === claims.sub);
}

// Listening can't add up to more than real time (keeps the leaderboard fair).
// A play ends at p.at, so it can't have started before this profile's previous
// play ended (15 s spare for crossfades). A profile counts at most 24 hours of
// listening a day, and one network (a home, say) at most 72 hours. Plays past
// that are still kept, with no minutes. Returns the seconds to count.
const DAY_LISTEN = 24 * 3600;
const NETWORK_DAY_LISTEN = 72 * 3600;
async function fairSeconds(db, viewer, device, p) {
  let secs = p.seconds;
  const prev = await db.prepare('SELECT MAX(at) AS at FROM plays WHERE viewer = ? AND at <= ?').bind(viewer, p.at).first();
  if (prev?.at) secs = Math.min(secs, Math.max(0, Math.round((Date.parse(p.at) - Date.parse(prev.at)) / 1000) + 15));
  const [mine, home] = await Promise.all([budgetUsed(db, 'listen', viewer), budgetUsed(db, 'listen-net', device)]);
  secs = Math.max(0, Math.min(secs, DAY_LISTEN - mine, NETWORK_DAY_LISTEN - home));
  if (secs > 0) await Promise.all([budgetSpend(db, 'listen', viewer, secs), budgetSpend(db, 'listen-net', device, secs)]);
  return secs;
}

async function body(req) {
  const text = await req.text();
  if (text.length > 16000) throw Object.assign(new Error('Request too large'), { status: 413 });
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw Object.assign(new Error('Bad request'), { status: 400 });
  }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const q = url.searchParams;
    const m = req.method;
    try {
      // The app download, joined from parts when it's bigger than 25 MB (apk.js).
      if (parts[0] === 'app' && parts[1] === 'Neevora.apk' && (m === 'GET' || m === 'HEAD')) return apkDownload(req, env);

      if (!parts.length || parts[0] === 'health') return json(200, { ok: true, youtube: Boolean(env.YOUTUBE_API_KEY) });

      // ---- The website (served from public/) reaches music catalogs through here,
      // like the Android app does with its own HTTP client. Only these sites, only reading.
      if (parts[0] === '__phone-fetch') return relay(req, q);

      // ---- Shared playlist links and QR codes ----
      if (parts[0] === 'join' && m === 'GET') return joinRedirect(url, parts);

      // ---- The owner's sheets (and today's YouTube quota) ----
      if (parts[0] === 'sheets' && m === 'GET') {
        if (!sameSecret(bearer(req), env.ADMIN_TOKEN)) return fail(403, 'Not allowed');
        if (parts[1] === 'quota.json') {
          const t = await quotaMeter(env.DB).today();
          return json(200, { day: quotaDay(), units: t?.units || 0, exhausted: Boolean(t?.exhausted), limit: QUOTA_LIMIT, googleLimit: 10000 });
        }
        const out = (await sheet(env, parts[1])) ?? (await communitySheets(env, parts[1], csv, stamp));
        if (out == null) return fail(404, 'No such sheet');
        return new Response(out, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' } });
      }

      const device = await who(req);

      // ---- Request limits per network (Cloudflare's own counters, no database use) ----
      // Community song files and covers aren't counted (a page shows many covers).
      const media = parts[0] === 'community' && (parts[3] === 'audio' || parts[3] === 'cover') && (m === 'GET' || m === 'HEAD');
      if (!media && !(await underLimit(env.LIMIT, device))) return fail(429, 'Too many requests. Please wait a minute.');
      // Reads that go through a lot of the database: a shared playlist, a community library.
      const heavy =
        m === 'GET' &&
        ((parts[0] === 'shared' && parts.length === 2) || (parts[0] === 'community' && parts[1] === 'libraries' && parts[2] && !parts[3]));
      if (heavy && !(await underLimit(env.HEAVY, device))) return fail(429, 'Too many requests. Please wait a minute.');

      // ---- Community libraries (songs listeners publish themselves) ----
      // Changes need a real profile: a made-up ID can't get its own song space.
      if (parts[0] === 'community') {
        const changes = !['GET', 'HEAD', 'OPTIONS'].includes(m);
        if (changes && req.headers.get('x-viewer') && !(await knownViewer(env, req.headers.get('x-viewer')))) return fail(401, 'Please tell us your name and age first');
        return community(req, env, parts, allowed, device, deviceMeter(env.DB, device));
      }

      // ---- Shared (collaborative) playlists ----
      if (parts[0] === 'shared') return shared(req, env, parts, allowed, device);

      // ---- Listen together: rooms where friends hear the same song at once (together.js) ----
      if (parts[0] === 'together') return together(req, env, parts, allowed, device);

      // ---- AI: what lyrics mean, and timed lyrics for free songs without any (ai.js) ----
      if (parts[0] === 'ai') {
        if (req.method === 'POST' && !(await knownViewer(env, req.headers.get('x-viewer')))) return fail(401, 'Please tell us your name and age to listen');
        return ai(req, env, parts, allowed, device, d1Cache(env.DB, 'ai:'));
      }

      // ---- Open podcasts: a podcast's RSS feed, read for the website (podcasts.js) ----
      if (parts[0] === 'podcast' && parts[1] === 'feed') {
        if (!(await allowed(env, device, 'podfeed', 120, 3600 * 1000))) return fail(429, 'Too many requests. Please wait a little.');
        return podcastFeed(req, env, q, { json, fail, device, ctx });
      }

      // ---- The leaderboard: who listened most (board.js) ----
      if (parts[0] === 'board') {
        if (!(await allowed(env, device, 'board', 120, 3600 * 1000))) return fail(429, 'Too many requests. Please wait a little.');
        return board(req, env, parts, { json, fail, isId, body, knownViewer });
      }

      // ---- Neevora Anywhere: a signed-in listener's data across devices ----
      if (parts[0] === 'sync') return sync(req, env, parts, allowed, device);

      // ---- Sign-in accounts ----
      if (parts[0] === 'account') {
        if (m === 'POST' && !(await allowed(env, device, 'account', 60, 3600 * 1000))) return fail(429, 'Too many sign-ins. Please wait a little.');
        return account(req, env);
      }

      // ---- Profiles ----
      if (parts[0] === 'viewers' && m === 'POST') {
        const b = await body(req);
        if (!isId(b.id)) return fail(400, 'Bad profile');
        const { name, age } = validateProfile(b);
        const old = await env.DB.prepare('SELECT name, age FROM viewers WHERE id = ?').bind(b.id).first();
        if (!old && !(await allowed(env, device, 'new-profile', 5, 3600 * 1000))) return fail(429, 'Too many new profiles from this device. Please try again later.');
        // Renaming (or a new age) needs the owning account's proof, not just the profile ID.
        if (old && (old.name !== name || Number(old.age) !== age) && !(await ownsProfile(env, req, b.id, b))) return fail(403, 'Only the account that owns this profile can change it');
        const joined = /^\d{4}-\d{2}-\d{2}T/.test(b.joined || '') ? b.joined : now();
        await env.DB.prepare(
          `INSERT INTO viewers (id, name, age, joined, last_seen) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, age = excluded.age, last_seen = excluded.last_seen`,
        ).bind(b.id, name, age, joined, now()).run();
        return json(200, { ok: true });
      }
      if (parts[0] === 'viewers' && m === 'DELETE') {
        const id = parts[1];
        if (!isId(id)) return fail(400, 'Bad profile');
        // A profile tied to a sign-in account (with its data on every device) is
        // deleted only with that account's proof, not with the profile ID alone.
        const b = await body(req).catch(() => ({}));
        if (!(await ownsProfile(env, req, id, b))) return fail(403, 'Only the account that owns this profile can delete it');
        const done = await env.DB.batch([
          env.DB.prepare('DELETE FROM plays WHERE viewer = ?').bind(id),
          env.DB.prepare('DELETE FROM board WHERE viewer = ?').bind(id),
          // Neevora Anywhere data of the account tied to this profile goes too.
          env.DB.prepare('DELETE FROM sync WHERE uid IN (SELECT uid FROM accounts WHERE viewer = ?)').bind(id),
          env.DB.prepare('DELETE FROM accounts WHERE viewer = ?').bind(id),
          env.DB.prepare('DELETE FROM viewers WHERE id = ?').bind(id),
        ]);
        // A deleted profile leaves the leaderboard at once, not when the cache runs out.
        // (Only when a profile was really deleted: a made-up ID changes nothing.)
        if (done.at(-1)?.meta?.changes) await forgetBoard(env);
        return json(200, { ok: true });
      }
      if (parts[0] === 'plays' && m === 'POST') {
        const b = await body(req);
        if (!(await knownViewer(env, b.viewer))) return fail(404, 'Profile not found');
        if (!(await allowed(env, device, 'play', 300, 3600 * 1000))) return fail(429, 'Too many plays');
        // The app sends its saved play record, where the song's ID is "trackId".
        const sent = { ...(b.play || {}) };
        if (sent.id == null && sent.trackId != null) sent.id = sent.trackId;
        // The phone's own time, unless it's in the future (a wrong clock) or more
        // than 30 days old (plays saved offline are sent later, but not that late).
        const sentAt = /^\d{4}-\d{2}-\d{2}T/.test(sent.at || '') ? Date.parse(sent.at) : NaN;
        const fair = sentAt <= Date.now() + 5 * 60000 && sentAt >= Date.now() - 30 * 86400000;
        const p = playRecord(sent, fair ? new Date(sentAt).toISOString() : now());
        // Sent twice (the page closed before our reply): count it once.
        const twin = await env.DB.prepare('SELECT 1 FROM plays WHERE viewer = ? AND at = ? AND track_id = ? LIMIT 1').bind(b.viewer, p.at, p.trackId).first();
        if (twin) return json(200, { ok: true });
        // A play can't last much longer than its song (keeps the leaderboard fair).
        // (Durations are in ms; a small number is taken as seconds, from older song sources.)
        const songSecs = p.duration > 20000 ? p.duration / 1000 : p.duration;
        if (songSecs > 0) p.seconds = Math.min(p.seconds, Math.round(songSecs) + 30);
        p.seconds = await fairSeconds(env.DB, b.viewer, device, p);
        await env.DB.batch([
          env.DB.prepare('INSERT INTO plays (viewer, at, track_id, title, artist, album, seconds) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(b.viewer, p.at, p.trackId, p.title, p.artist, p.album, p.seconds),
          env.DB.prepare('UPDATE viewers SET last_seen = ? WHERE id = ?').bind(now(), b.viewer),
        ]);
        return json(200, { ok: true });
      }

      // ---- Feedback ----
      if (parts[0] === 'feedback' && m === 'POST') {
        const b = await body(req);
        const message = String(b.message || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, 2000);
        if (message.length < 3) return fail(400, 'Please write a few words');
        if (!(await allowed(env, device, 'feedback', 5, 10 * 60 * 1000))) return fail(429, 'Thanks! You have sent a lot of feedback just now. Please try again in a few minutes.');
        const rating = Number(b.rating);
        await env.DB.prepare('INSERT INTO feedback (at, rating, kind, message, name, age, viewer, screen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(
            now(),
            Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null,
            ['idea', 'bug', 'love', 'other'].includes(b.kind) ? b.kind : 'other',
            message,
            clean(b.name, 40),
            Number.isInteger(Number(b.age)) ? Number(b.age) : null,
            isId(b.viewerId) ? b.viewerId.slice(0, 8) : '',
            clean(b.screen, 40),
          )
          .run();
        return json(200, { ok: true });
      }

      // ---- YouTube: only for listeners with a profile, and not too often ----
      if (['yt', 'ytplaylists', 'ytplaylist', 'ytvideos', 'ytalt', 'yttalks', 'ytepisodes'].includes(parts[0]) && m === 'GET') {
        if (!(await knownViewer(env, req.headers.get('x-viewer')))) return fail(401, 'Please tell us your name and age to listen');
        if (!(await allowed(env, device, 'youtube', 150, 3600 * 1000))) return fail(429, 'Too many songs too quickly. Please wait a little.');
        const key = env.YOUTUBE_API_KEY;
        // Podcasts & talks (core/talks.js): playlist shelves, and a search for long videos.
        if (parts[0] === 'yttalks' || parts[0] === 'ytepisodes') {
          if (!key) return json(200, { playlists: [], episodes: [], disabled: true, categories: TALK_CATEGORIES });
          const talks = createTalks({ fetch, cache: d1Cache(env.DB, 'talk:'), key, meter: deviceMeter(env.DB, device) });
          if (parts[0] === 'yttalks') return json(200, { playlists: await talks.featuredTalks(q.get('category') || ''), categories: TALK_CATEGORIES });
          const term = (q.get('q') || '').trim().slice(0, 80);
          if (!term) return fail(400, 'Type something to search');
          // A search uses 100 of the day's 10,000 YouTube units: fewer per device.
          if (!(await allowed(env, device, 'ytsearch', 30, 3600 * 1000))) return fail(429, 'Too many searches. Please wait a little.');
          return json(200, await talks.searchEpisodes(term, q.get('length') === 'medium' ? 'medium' : 'long'));
        }
        if (parts[0] === 'yt') {
          const trackId = q.get('id') || '';
          const title = (q.get('title') || '').slice(0, 200);
          if (!/^(\d+|sp:[A-Za-z0-9]{22}|tx:[a-f0-9]{16})$/.test(trackId) || !title) return fail(400, 'Missing song details');
          const yt = createYouTube({ fetch, cache: d1Cache(env.DB, 'yt:'), key, log: console.log, meter: deviceMeter(env.DB, device) });
          return json(
            200,
            await yt.findVideos({
              id: trackId,
              title,
              artist: (q.get('artist') || '').slice(0, 200),
              duration: Number(q.get('duration')) || 0,
              prefer: q.get('prefer') === 'video' ? 'video' : 'art',
            }),
          );
        }
        const lists = createPlaylists({ fetch, cache: d1Cache(env.DB, 'pl:'), key, meter: deviceMeter(env.DB, device) });
        if (parts[0] === 'ytplaylists') {
          if (!key) return json(200, { playlists: [], disabled: true, categories: PLAYLIST_CATEGORIES });
          const term = (q.get('q') || '').trim().slice(0, 80);
          // A search uses 100 of the day's 10,000 YouTube units: fewer per device.
          if (term && !(await allowed(env, device, 'ytsearch', 30, 3600 * 1000))) return fail(429, 'Too many searches. Please wait a little.');
          const playlists = term ? await lists.searchPlaylists(term) : await lists.featuredPlaylists(q.get('category') || 'top');
          return json(200, { playlists, categories: PLAYLIST_CATEGORIES });
        }
        // Another upload of a video that stopped playing (removed, channel closed, blocked here).
        if (parts[0] === 'ytalt') {
          if (!key) return json(200, { videoIds: [] });
          const videoId = q.get('id') || '';
          const title = (q.get('title') || '').slice(0, 200);
          if (!/^[\w-]{11}$/.test(videoId) || !title) return fail(400, 'Missing video details');
          return json(200, await lists.replacementVideos({ videoId, title, artist: (q.get('artist') || '').slice(0, 120), duration: Number(q.get('duration')) || 0 }));
        }
        // Songs for a YouTube Mix (its video ids come from YouTube's player on the device).
        if (parts[0] === 'ytvideos') {
          if (!key) return fail(503, 'YouTube is not available');
          return json(200, await lists.videoTracks((q.get('ids') || '').split(',').slice(0, 50)));
        }
        const id = parts[1];
        if (!/^[\w-]{10,64}$/.test(id || '')) return fail(400, 'Bad playlist id');
        return json(200, await lists.playlistTracks(id));
      }

      return fail(404, 'Unknown endpoint');
    } catch (err) {
      const status = [400, 401, 403, 404, 405, 413, 429].includes(err.status) ? err.status : 502;
      // Unexpected problems are logged here; the listener gets a plain message,
      // never the database's or YouTube's own error text.
      if (status === 502) console.log('[neevora]', parts[0], err.message);
      return fail(status, status === 502 ? 'Something went wrong. Please try again.' : err.message || 'Something went wrong');
    }
  },

  // Every 30 minutes (wrangler.toml [triggers]): new uploads on the owner's YouTube channels.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(syncAll(env, quotaMeter(env.DB)));
  },
};
