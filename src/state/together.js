// Listen together: friends hear the same song at the same moment.
// The host's phone tells the room what it's playing (song, playing/paused,
// position, what's next); each friend's phone plays that song from its own
// usual source and keeps in step. Friends can add songs to the host's queue.
// The room lives in the Neevora cloud (worker/src/together.js).
import { createStore } from '../lib/store.js';
import { CLOUD } from '../lib/community.js';
import { addToQueue, currentTrack, player, playListAt, seek, togglePlay } from './player.js';
import { profile } from './profile.js';
import { slim } from './history.js';
import { toast } from './ui.js';

// status: 'idle' | 'connecting' | 'live' | 'ended'
export const together = createStore({ status: 'idle', code: null, role: null, members: [], hostHere: false, following: true, host: null, reactions: [], error: null });

let ws = null;
let key = null;
let retry = 0;
let offset = 0; // server clock - this phone's clock
let stopHost = null;
let lastSynced = null;
let syncingUntil = 0;

const serverNow = () => Date.now() + offset;
const wsUrl = (code, q) => CLOUD.replace(/^http/, 'ws') + `/together/${code}/ws?` + new URLSearchParams(q);
const myName = () => profile.get().name || 'Friend';
const sendable = (t) => t && !/^(loc|up):/.test(t.id || '') && !t.vault;

function send(msg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
}

/* ---------- Host ---------- */
function hostState() {
  const s = player.get();
  const t = currentTrack();
  return {
    track: sendable(t) ? slim(t) : null,
    playing: s.playing,
    time: s.time || 0,
    upcoming: s.queue
      .slice(s.index + 1, s.index + 11)
      .filter(sendable)
      .map(slim),
  };
}
function startHosting() {
  let last = '';
  const push = (force) => {
    const st = hostState();
    const sig = `${st.track?.id}|${st.playing}|${st.upcoming.map((t) => t.id).join(',')}`;
    if (!force && sig === last) return;
    last = sig;
    send({ type: 'state', state: st });
  };
  const unsub = player.subscribe(() => push(false));
  // Every few seconds the position too, so friends stay in step (and follow a seek).
  const beat = setInterval(() => push(true), 5000);
  push(true);
  return () => {
    unsub();
    clearInterval(beat);
  };
}

/* ---------- Friend ---------- */
let lastState = null;
function follow(st) {
  if (!st?.track) return;
  lastState = st;
  together.set({ host: st.host || null });
  if (!together.get().following) return;
  const elapsed = st.playing ? Math.max(0, (serverNow() - st.at) / 1000) : 0;
  const at = st.time + elapsed;
  const local = player.get();
  const cur = currentTrack();
  syncingUntil = Date.now() + 4000;
  if (cur?.id !== st.track.id) {
    lastSynced = st.track.id;
    playListAt([st.track, ...(st.upcoming || [])], 0, at, 'together:' + together.get().code);
    if (!st.playing) setTimeout(() => player.get().playing && togglePlay(), 2500);
    return;
  }
  lastSynced = cur.id;
  if (st.playing !== local.playing && !local.loading) togglePlay();
  if (st.playing && local.playing && Math.abs(local.time - at) > 2.5) seek(at);
}
// The friend picked another song themselves: stop following until they sync again.
player.subscribe(() => {
  const t = together.get();
  if (t.role !== 'guest' || !t.following || Date.now() < syncingUntil) return;
  const id = currentTrack()?.id;
  if (id && lastSynced && id !== lastSynced) {
    together.set({ following: false });
    toast('You picked your own song. Tap "Sync" to hear the room again.');
  }
});

/* ---------- The connection ---------- */
function connect(code, q) {
  together.set({ status: 'connecting', code, error: null });
  const sock = new WebSocket(wsUrl(code, q));
  ws = sock;
  let pinger = null;
  sock.onopen = () => {
    retry = 0;
    const ping = () => send({ type: 'ping', t: Date.now() });
    ping();
    pinger = setInterval(ping, 25000);
  };
  sock.onmessage = (e) => {
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.type === 'pong') {
      const rtt = Date.now() - m.t;
      offset = m.now + rtt / 2 - Date.now();
    } else if (m.type === 'welcome') {
      offset = m.now - Date.now();
      together.set({ status: 'live', role: m.role, members: m.members, hostHere: m.hostHere });
      if (m.role === 'host') {
        stopHost?.();
        stopHost = startHosting();
      } else follow(m.state);
    } else if (m.type === 'members') together.set({ members: m.members, hostHere: m.hostHere });
    else if (m.type === 'state') follow(m.state);
    else if (m.type === 'suggest') {
      addToQueue(m.track);
      toast(`${m.from} added “${m.track.title}” to the queue`);
    } else if (m.type === 'suggested' && together.get().role === 'guest') {
      toast(`${m.from} added “${m.track.title}”`);
    } else if (m.type === 'react') {
      const r = { id: Math.random(), emoji: m.emoji, from: m.from };
      together.set((s) => ({ reactions: [...s.reactions, r].slice(-8) }));
      setTimeout(() => together.set((s) => ({ reactions: s.reactions.filter((x) => x !== r) })), 3000);
    } else if (m.type === 'ended') {
      leave(true);
      together.set({ status: 'ended' });
    }
  };
  sock.onclose = (e) => {
    clearInterval(pinger);
    if (ws !== sock) return;
    const t = together.get();
    if (t.status === 'idle' || t.status === 'ended') return;
    if (e.code === 1000 && e.reason === 'ended') return;
    // Couldn't get in at all (wrong code, full room) on the first try.
    if (t.status === 'connecting' && retry >= 2) {
      together.set({ status: 'idle', error: "Couldn't join that room. Check the code, or the room may have ended." });
      return;
    }
    // A dropped connection (the phone slept, the signal went): back in a moment.
    retry++;
    together.set({ status: 'connecting' });
    setTimeout(() => ws === sock && connect(code, q), Math.min(15000, 1000 * 2 ** Math.min(retry, 4)));
  };
}

export async function startRoom() {
  leave();
  const r = await fetch(CLOUD + '/together', { method: 'POST' }).then((x) => x.json().then((b) => (x.ok ? b : Promise.reject(new Error(b.error || "Couldn't make a room")))));
  key = r.key;
  together.set({ role: 'host', following: true });
  connect(r.code, { role: 'host', key, name: myName() });
  return r.code;
}

export function joinRoom(code) {
  const c = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (c.length !== 6) throw new Error('Room codes have 6 letters and numbers');
  leave();
  together.set({ role: 'guest', following: true });
  connect(c, { role: 'guest', name: myName() });
}

export function leave(quiet = false) {
  // The host leaving on purpose ends the room for everyone.
  if (!quiet && together.get().role === 'host') send({ type: 'end' });
  stopHost?.();
  stopHost = null;
  const sock = ws;
  ws = null;
  key = null;
  lastSynced = null;
  try {
    sock?.close(1000, 'bye');
  } catch {
    /* closed */
  }
  if (!quiet) together.set({ status: 'idle', code: null, role: null, members: [], hostHere: false, following: true, host: null, error: null });
}

export const suggest = (track) => {
  if (!sendable(track)) return toast("Songs stored on your phone can't be shared");
  send({ type: 'suggest', track: slim(track) });
};
export const react = (emoji) => send({ type: 'react', emoji });
export function syncAgain() {
  together.set({ following: true });
  lastSynced = null;
  follow(lastState);
  toast('Back in sync with the room');
}

export const roomLink = (code) => `${CLOUD}/#/together/${code}`;
