// Listen together: a host plays music and friends hear the same song at the
// same moment, each on their own phone (each phone plays the song from its
// usual source: only song details and timing travel, never audio).
//
//   POST /together                     new room -> { code, key }  (key: the host's secret)
//   GET  /together/:code               { exists, members, hostHere }
//   GET  /together/:code/ws?role=host&key=…&name=…   the host (WebSocket)
//   GET  /together/:code/ws?role=guest&name=…        a friend (WebSocket)
//
// Messages (JSON):
//   host  -> room   { type: 'state', state: { track, playing, time, upcoming[] } }
//   host  -> room   { type: 'perms', perms: { play, seek, change, queue } }   what friends may do
//   guest -> host   { type: 'suggest', track, next? } (a song for the shared queue)
//   guest -> host   { type: 'control', action, playing? | time? | track? }
//                   action: 'play' | 'seek' | 'next' | 'prev' | 'song' | 'remove'
//                   (passed on only if the host allows it; else { type: 'denied', need })
//   any   -> all    { type: 'react', emoji }
//   any   -> room   { type: 'ping', t }  -> { type: 'pong', t, now }
//   room  -> any    { type: 'welcome', you, now, state, members } / { type: 'members', members, hostHere }
//                   { type: 'state', state } / { type: 'perms', perms } / { type: 'ended' }
// A room is one Durable Object (free plan, SQLite storage). It closes 8 hours
// after it was made, or 15 minutes after the host leaves for good.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (status, error) => json(status, { error });
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const isCode = (c) => typeof c === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(c);
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
const LIFETIME = 8 * 3600 * 1000;
const HOST_GRACE = 15 * 60 * 1000;
const MAX_MEMBERS = 25;

// What friends may do, chosen by the host. Until they choose: add songs only.
const DEFAULT_PERMS = { play: false, seek: false, change: false, queue: true };
const cleanPerms = (p) => Object.fromEntries(Object.keys(DEFAULT_PERMS).map((k) => [k, typeof p?.[k] === 'boolean' ? p[k] : DEFAULT_PERMS[k]]));
// The permission each control needs.
const NEEDS = { play: 'play', seek: 'seek', next: 'change', prev: 'change', song: 'change', remove: 'queue' };

function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
}
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

// Only what's needed to find and play a song; never a file.
function slimTrack(t) {
  if (!t || typeof t !== 'object') return null;
  const out = {};
  for (const k of ['id', 'title', 'artist', 'artistId', 'album', 'albumId', 'artwork', 'preview', 'duration', 'videoId', 'audius', 'src', 'genre', 'explicit', 'link', 'downloadable']) {
    const v = t[k];
    if (v == null || v === '') continue;
    if (typeof v === 'string') out[k] = clean(v, 500);
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  if (!out.id || !out.title) return null;
  // Song files on someone's own phone can't be shared (the song itself still can,
  // if it has another source; a file address is just left out).
  if (/^(loc|up):/.test(out.id)) return null;
  if (out.src && !/^https:\/\//.test(out.src)) delete out.src;
  // Other addresses a listener's phone will open or load: https or Neevora's own
  // (no javascript:, http:, data: or other schemes).
  for (const k of ['link', 'artwork', 'preview']) if (out[k] && /^[a-z][a-z0-9+.-]*:/i.test(out[k]) && !/^https:\/\//i.test(out[k])) delete out[k];
  return out;
}

export async function together(req, env, parts, allowed, device) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (!env.ROOMS) return fail(503, 'Listen together is not available right now');
  const [, code, sub] = parts;
  if (!code) {
    if (req.method !== 'POST') return fail(405, 'Not allowed');
    if (!(await allowed(env, device, 'together', 20, 3600 * 1000))) return fail(429, 'Too many rooms. Please wait a little.');
    for (let tries = 0; tries < 5; tries++) {
      const c = newCode();
      const key = hex(16);
      const r = await env.ROOMS.get(env.ROOMS.idFromName(c)).fetch('https://room/init', { method: 'POST', body: JSON.stringify({ key, code: c }) });
      if (r.ok) return json(200, { code: c, key });
    }
    return fail(503, 'Could not make a room. Try again.');
  }
  if (!isCode(code)) return fail(404, 'That room code is not right');
  const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
  if (sub === 'ws') {
    if (req.headers.get('Upgrade') !== 'websocket') return fail(426, 'Use a WebSocket');
    return stub.fetch(req);
  }
  if (req.method === 'GET' && !sub) return stub.fetch('https://room/info').then(async (r) => json(r.status, await r.json()));
  return fail(404, 'Unknown endpoint');
}

export class TogetherRoom {
  constructor(state) {
    this.ctx = state;
    this.rates = new WeakMap(); // messages per person, for the flood limit
  }

  async get(k, d = null) {
    return (await this.ctx.storage.get(k)) ?? d;
  }

  members() {
    return this.ctx.getWebSockets().map((ws) => {
      const a = ws.deserializeAttachment() || {};
      return { id: a.id, name: a.name, role: a.role };
    });
  }

  send(ws, msg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* gone */
    }
  }

  broadcast(msg, except = null) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      try {
        ws.send(s);
      } catch {
        /* gone */
      }
    }
  }

  hostHere() {
    return this.ctx.getWebSockets('host').length > 0;
  }

  shareMembers() {
    this.broadcast({ type: 'members', members: this.members(), hostHere: this.hostHere() });
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/init') {
      if (await this.get('key')) return new Response('taken', { status: 409 });
      const { key, code } = await req.json();
      await this.ctx.storage.put({ key, code, created: Date.now() });
      await this.ctx.storage.setAlarm(Date.now() + LIFETIME);
      return new Response('ok');
    }
    const key = await this.get('key');
    if (url.pathname === '/info') {
      return Response.json({ exists: Boolean(key), members: key ? this.members().length : 0, hostHere: this.hostHere() }, { status: key ? 200 : 404 });
    }
    if (!key) return fail(404, 'This room has ended');
    const role = url.searchParams.get('role') === 'host' ? 'host' : 'guest';
    if (role === 'host' && url.searchParams.get('key') !== key) return fail(403, 'Only the host can do that');
    // Guests can't fill the room so the host can't get back in.
    if (role === 'guest' && this.ctx.getWebSockets('guest').length >= MAX_MEMBERS - 1) return fail(429, 'This room is full');
    if (role === 'host' && this.ctx.getWebSockets('host').length >= 3) return fail(429, 'The host is already here');
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const id = hex(4);
    const name = clean(url.searchParams.get('name'), 30) || (role === 'host' ? 'Host' : 'Friend');
    this.ctx.acceptWebSocket(server, [role]);
    server.serializeAttachment({ id, name, role });
    if (role === 'host') {
      // The host is back: the room carries on.
      await this.ctx.storage.delete('hostLeftAt');
      const created = await this.get('created', Date.now());
      await this.ctx.storage.setAlarm(created + LIFETIME);
    }
    this.send(server, { type: 'welcome', you: id, role, now: Date.now(), state: await this.get('state'), perms: await this.get('perms', DEFAULT_PERMS), members: this.members(), hostHere: this.hostHere(), code: await this.get('code') });
    this.shareMembers();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 20000) return;
    // At most 30 messages in 10 seconds from one person (the app sends far
    // fewer); someone flooding the room is disconnected.
    const now = Date.now();
    const rate = this.rates.get(ws) || { from: now, n: 0 };
    if (now - rate.from > 10000) Object.assign(rate, { from: now, n: 0 });
    rate.n += 1;
    this.rates.set(ws, rate);
    if (rate.n > 30) {
      try {
        ws.close(1008, 'Too many messages');
      } catch {
        /* already closed */
      }
      return;
    }
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const me = ws.deserializeAttachment() || {};
    if (msg.type === 'ping') return this.send(ws, { type: 'pong', t: msg.t, now: Date.now() });
    if (msg.type === 'state' && me.role === 'host') {
      const s = msg.state || {};
      const state = {
        track: slimTrack(s.track),
        playing: Boolean(s.playing),
        time: Math.max(0, Number(s.time) || 0),
        upcoming: Array.isArray(s.upcoming) ? s.upcoming.slice(0, 10).map(slimTrack).filter(Boolean) : [],
        at: Date.now(),
        host: me.name,
      };
      await this.ctx.storage.put('state', state);
      this.broadcast({ type: 'state', state }, ws);
      return;
    }
    if (msg.type === 'perms' && me.role === 'host') {
      const perms = cleanPerms(msg.perms);
      await this.ctx.storage.put('perms', perms);
      this.broadcast({ type: 'perms', perms }, ws);
      return;
    }
    if (msg.type === 'control' && me.role === 'guest') {
      const need = Object.hasOwn(NEEDS, msg.action) ? NEEDS[msg.action] : null;
      if (!need) return;
      if (!(await this.get('perms', DEFAULT_PERMS))[need]) return this.send(ws, { type: 'denied', need });
      const out = { type: 'control', action: msg.action, from: me.name };
      if (msg.action === 'play') out.playing = Boolean(msg.playing);
      if (msg.action === 'seek') out.time = Math.max(0, Number(msg.time) || 0);
      if (msg.action === 'song' || msg.action === 'remove') {
        out.track = slimTrack(msg.track);
        if (!out.track) return;
      }
      for (const host of this.ctx.getWebSockets('host')) this.send(host, out);
      return;
    }
    if (msg.type === 'suggest' && me.role === 'guest') {
      if (!(await this.get('perms', DEFAULT_PERMS)).queue) return this.send(ws, { type: 'denied', need: 'queue' });
      const track = slimTrack(msg.track);
      if (!track) return;
      for (const host of this.ctx.getWebSockets('host')) this.send(host, { type: 'suggest', track, next: Boolean(msg.next), from: me.name });
      this.broadcast({ type: 'suggested', track, from: me.name }, ws);
      return;
    }
    if (msg.type === 'end' && me.role === 'host') {
      await this.finish();
      return;
    }
    if (msg.type === 'react') {
      const emoji = clean(msg.emoji, 8);
      if (emoji) this.broadcast({ type: 'react', emoji, from: me.name });
    }
  }

  async webSocketClose(ws) {
    try {
      ws.close(1000, 'bye');
    } catch {
      /* already closed */
    }
    await this.left(ws);
  }

  async webSocketError(ws) {
    await this.left(ws);
  }

  async left(ws) {
    const me = ws.deserializeAttachment() || {};
    // The socket is still listed while it closes: leave it out.
    const others = this.ctx.getWebSockets().filter((w) => w !== ws);
    const hostHere = others.some((w) => (w.deserializeAttachment() || {}).role === 'host');
    const members = others.map((w) => {
      const a = w.deserializeAttachment() || {};
      return { id: a.id, name: a.name, role: a.role };
    });
    this.broadcast({ type: 'members', members, hostHere }, ws);
    if (me.role === 'host' && !hostHere) {
      await this.ctx.storage.put('hostLeftAt', Date.now());
      await this.ctx.storage.setAlarm(Date.now() + HOST_GRACE);
    }
  }

  async alarm() {
    const created = await this.get('created', 0);
    const hostLeftAt = await this.get('hostLeftAt', 0);
    const expired = Date.now() >= created + LIFETIME;
    const hostGone = hostLeftAt && !this.hostHere() && Date.now() >= hostLeftAt + HOST_GRACE - 1000;
    if (!expired && !hostGone) {
      if (hostLeftAt) await this.ctx.storage.setAlarm(hostLeftAt + HOST_GRACE);
      else await this.ctx.storage.setAlarm(created + LIFETIME);
      return;
    }
    await this.finish();
  }

  // The room ends: everyone is told, and nothing is kept.
  async finish() {
    this.broadcast({ type: 'ended' });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(1000, 'ended');
      } catch {
        /* gone */
      }
    }
    await this.ctx.storage.deleteAll();
  }
}
