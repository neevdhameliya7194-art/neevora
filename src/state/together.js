// Listen together: friends hear the same song at the same moment.
// The host's phone tells the room what it's playing (song, playing/paused,
// position, what's next); each friend's phone plays that song from its own
// usual source and keeps in step. The host chooses what friends may do: pause,
// jump within a song, change the song, add to the queue. A friend's buttons
// then act on the room (the host's phone does it, and everyone follows).
// The room lives in the Neevora cloud (worker/src/together.js).
import { createStore, load, save } from '../lib/store.js';
import { CLOUD } from '../lib/community.js';
import { addToQueue, currentTrack, jumpTo, next, player, playListAt, playNext, prev, remote, removeFromQueue, seek, togglePlay } from './player.js';
import { profile } from './profile.js';
import { slim } from './history.js';
import { toast } from './ui.js';

// status: 'idle' | 'connecting' | 'live' | 'ended'
const PERMS_KEY = 'neevora.roomPerms';
export const DEFAULT_PERMS = { play: false, seek: false, change: false, queue: true };
export const together = createStore({ perms: DEFAULT_PERMS, status: 'idle', code: null, role: null, members: [], hostHere: false, following: true, host: null, reactions: [], error: null });

let ws = null;
let key = null;
let retry = 0;
let offset = 0; // server clock - this phone's clock
let stopHost = null;
let applying = false; // the room (not the listener) is moving this player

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
    playing: s.playing || s.loading, // still loading counts: friends shouldn't stop between songs
    time: s.time || 0,
    upcoming: s.queue
      .slice(s.index + 1, s.index + 11)
      .filter(sendable)
      .map(slim),
  };
}
function startHosting() {
  let last = '';
  let sent = { at: 0, time: 0, playing: false };
  let later = null;
  const push = (force) => {
    const st = hostState();
    const sig = `${st.track?.id}|${st.playing}|${st.upcoming.map((t) => t.id).join(',')}`;
    // Jumped to another moment: friends hear it straight away too.
    const expected = sent.time + (sent.playing ? (Date.now() - sent.at) / 1000 : 0);
    const jumped = !player.get().loading && Math.abs(st.time - expected) > 2;
    if (!force && sig === last && !jumped) return;
    // Quick changes in a row (dragging, skipping) go out at most about twice a second.
    const wait = 450 - (Date.now() - sent.at);
    if (wait > 0) {
      later ||= setTimeout(() => {
        later = null;
        push(true);
      }, wait);
      return;
    }
    last = sig;
    sent = { at: Date.now(), time: st.time, playing: st.playing };
    send({ type: 'state', state: st });
  };
  const unsub = player.subscribe(() => push(false));
  // Every few seconds the position too, so friends stay in step (and follow a seek).
  const beat = setInterval(() => push(true), 5000);
  push(true);
  return () => {
    unsub();
    clearInterval(beat);
    clearTimeout(later);
  };
}

// What friends may do in this room (remembered for the next one).
export function setPerms(patch) {
  const perms = { ...together.get().perms, ...patch };
  together.set({ perms });
  save(PERMS_KEY, perms);
  send({ type: 'perms', perms });
}

// A friend used a control the host allows (the room has already checked).
function applyControl(m) {
  const s = player.get();
  const upcoming = (id) => s.queue.findIndex((t, i) => i > s.index && t.id === id);
  if (m.action === 'play') {
    if (!s.queue.length || s.loading || m.playing === s.playing) return;
    togglePlay();
    toast(`${m.from} ${m.playing ? 'pressed play' : 'paused the music'}`);
  } else if (m.action === 'seek') {
    if (s.queue.length) seek(s.duration ? Math.min(m.time, s.duration) : m.time);
  } else if (m.action === 'next') {
    next(true); // "auto": a friend's skip doesn't change the host's own recommendations
    toast(`${m.from} skipped the song`);
  } else if (m.action === 'prev') {
    prev();
    toast(`${m.from} went back`);
  } else if (m.action === 'song') {
    const at = upcoming(m.track.id);
    if (at >= 0) jumpTo(at);
    else {
      playNext(m.track);
      jumpTo(s.index < 0 ? 0 : s.index + 1);
    }
    toast(`${m.from} played “${m.track.title}”`);
  } else if (m.action === 'remove') {
    const at = upcoming(m.track.id);
    if (at < 0) return;
    removeFromQueue(at);
    toast(`${m.from} removed “${m.track.title}”`);
  }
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
  const upcoming = st.upcoming || [];
  asRoom(() => {
    if (cur?.id !== st.track.id) {
      playListAt([st.track, ...upcoming], 0, at, 'together:' + together.get().code);
      // The room is paused: stop here too once the song is ready (unless it has started again).
      if (!st.playing) setTimeout(() => together.get().following && !lastState?.playing && player.get().playing && asRoom(togglePlay), 2500);
      return;
    }
    // The room's queue changed: show the same one here.
    const ids = (list) => list.map((t) => t.id).join('|');
    if (ids(local.queue.slice(local.index + 1)) !== ids(upcoming)) player.set({ queue: [cur, ...upcoming], index: 0, original: null });
    if (local.loading) return;
    if (st.playing !== local.playing) togglePlay();
    if (Math.abs(local.time - at) > (st.playing ? 2.5 : 1)) seek(at);
  });
}
function asRoom(fn) {
  applying = true;
  try {
    fn();
  } finally {
    applying = false;
  }
}

const NO = {
  play: 'Only the host can play and pause in this room',
  seek: 'Only the host can move within the song',
  change: 'Only the host can change the song in this room',
  queue: 'Only the host can add songs in this room',
};
function goSolo(message) {
  together.set({ following: false });
  toast(message + ' Tap “Sync” in the room to rejoin.');
}
// A friend's own buttons, while following the room. True: handled here.
remote.handle = (action, arg) => {
  const t = together.get();
  if (applying || t.role !== 'guest' || !t.following || !(t.status === 'live' || t.status === 'connecting')) return false;
  const room = lastState;
  if (!room?.track && action !== 'song' && action !== 'queue') return false; // nothing playing in the room yet
  const may = t.perms;
  const act = (msg) => {
    if (ws?.readyState === 1 && t.hostHere) send({ type: 'control', ...msg });
    else toast(t.hostHere ? 'Reconnecting to the room…' : 'The host stepped away. Try again when they are back.');
    return true;
  };
  const no = (what) => (toast(NO[what]), true);
  if (action === 'toggle') {
    const playing = !player.get().playing;
    if (playing === room.playing) return false; // just catching up with the room (e.g. the browser held the sound back)
    if (may.play) return act({ action: 'play', playing });
    if (playing) return no('play');
    goSolo('Paused just for you.');
    return false;
  }
  if (action === 'seek') return may.seek ? act({ action: 'seek', time: arg }) : no('seek');
  if (action === 'next' || action === 'prev') return may.change ? act({ action }) : no('change');
  if (action === 'song') {
    if (may.change && sendable(arg)) return act({ action: 'song', track: slim(arg) });
    goSolo('Playing your own song.');
    return false;
  }
  if (action === 'queue') {
    suggest(arg.track, arg.next);
    return true;
  }
  if (action === 'remove') return may.queue ? act({ action: 'remove', track: slim(arg) }) : no('queue');
  toast(action === 'clear' ? 'Only the host can clear the queue' : 'The host sets shuffle and repeat in this room');
  return true;
};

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
        send({ type: 'perms', perms: together.get().perms });
        stopHost?.();
        stopHost = startHosting();
      } else {
        together.set({ perms: { ...DEFAULT_PERMS, ...m.perms } });
        follow(m.state);
      }
    } else if (m.type === 'members') together.set({ members: m.members, hostHere: m.hostHere });
    else if (m.type === 'state') follow(m.state);
    else if (m.type === 'suggest') {
      (m.next ? playNext : addToQueue)(m.track);
      toast(`${m.from} added “${m.track.title}” ${m.next ? 'to play next' : 'to the queue'}`);
    } else if (m.type === 'control' && together.get().role === 'host') {
      applyControl(m);
    } else if (m.type === 'perms' && together.get().role === 'guest') {
      const before = together.get().perms;
      const perms = { ...DEFAULT_PERMS, ...m.perms };
      together.set({ perms });
      const gained = Object.keys(perms).some((k) => perms[k] && !before[k]);
      const lost = Object.keys(perms).some((k) => !perms[k] && before[k]);
      if (gained || lost) toast(gained ? 'The host gave you more control' : 'The host changed what friends can do');
    } else if (m.type === 'denied') {
      toast(NO[m.need] || 'Only the host can do that');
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
  together.set({ role: 'host', following: true, perms: load(PERMS_KEY, DEFAULT_PERMS) });
  connect(r.code, { role: 'host', key, name: myName() });
  return r.code;
}

export function joinRoom(code) {
  const c = String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (c.length !== 6) throw new Error('Room codes have 6 letters and numbers');
  leave();
  together.set({ role: 'guest', following: true, perms: DEFAULT_PERMS });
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
  lastState = null;
  try {
    sock?.close(1000, 'bye');
  } catch {
    /* closed */
  }
  if (!quiet) together.set({ status: 'idle', code: null, role: null, members: [], hostHere: false, following: true, host: null, error: null, perms: DEFAULT_PERMS });
}

export const suggest = (track, playsNext = false) => {
  const t = together.get();
  if (!t.perms.queue) return toast(NO.queue);
  if (!sendable(track)) return toast("Songs stored on your phone can't be shared");
  if (!t.hostHere || ws?.readyState !== 1) return toast(t.hostHere ? 'Reconnecting to the room…' : 'The host stepped away. Try again when they are back.');
  send({ type: 'suggest', track: slim(track), next: playsNext });
  toast(playsNext ? 'Sent to the room: plays next' : 'Sent to the room');
};
export const react = (emoji) => send({ type: 'react', emoji });
export function syncAgain() {
  together.set({ following: true });
  follow(lastState);
  toast('Back in sync with the room');
}

export const roomLink = (code) => `${CLOUD}/#/together/${code}`;
