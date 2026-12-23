// The viewer's profile: asked for on the first visit, kept on the server's
// data sheet, and identified in this browser by a private random ID.
import { createStore, load, save } from '../lib/store.js';
import { viewersApi } from '../lib/api.js';
import { player } from './player.js';
import { noteHeard } from './signals.js';
import { isPrivate, noteListen } from './history.js';

const KEY = 'neevora.profile';
// account: { uid, email, provider } once signed in with Google or email (state/account.js).
const EMPTY = { id: null, name: null, age: null, joined: null, account: null };
// Profiles from before sign-in (no account) were all cleared in v1.4.0: start fresh.
const saved = load(KEY, EMPTY);
export const profile = createStore(saved.id && !saved.account ? EMPTY : saved);
profile.subscribe(() => save(KEY, profile.get()));

export const hasProfile = () => Boolean(profile.get().id && profile.get().account);

export async function signUp(name, age) {
  const p = await viewersApi.create(name, age);
  profile.set({ id: p.id, name: p.name, age: p.age, joined: p.joined });
  return p;
}

export async function updateProfile(patch) {
  const p = await viewersApi.update(profile.get().id, patch);
  profile.set({ name: p.name, age: p.age });
  return p;
}

export async function deleteProfile() {
  // A profile tied to a sign-in account is deleted in the cloud only with that
  // account's proof (the profile ID alone isn't enough).
  const idToken = await import('../lib/firebase.js').then((f) => f.idToken()).catch(() => null);
  try {
    await viewersApi.remove(profile.get().id, idToken ? { idToken } : undefined);
  } catch (e) {
    if (e.status !== 404) throw e; // already gone is fine
  }
  profile.set(EMPTY);
  import('../lib/firebase.js').then((f) => f.firebaseSignOut()).catch(() => {});
}

// The server no longer knows this ID (e.g. its data was reset): ask again.
export function forgetIfMissing(err) {
  if (err?.status === 404) profile.set(EMPTY);
}

// The server refused a request for lack of a profile: show the welcome screen.
window.addEventListener('neevora:need-profile', () => profile.set(EMPTY));

/* ---------- Counting plays ----------
   A song joins the history once it has been listened to for 30 seconds
   (or nearly all of a short preview). Plays that couldn't be sent, for
   example while offline, wait in this browser and are sent later. */
const QUEUE_KEY = 'neevora.pendingPlays';
let pending = load(QUEUE_KEY, { items: [] }).items;
let flushing = false;

async function flush() {
  const { id } = profile.get();
  if (!id || flushing || !pending.length) return;
  flushing = true;
  try {
    while (pending.length) {
      const { track, seconds, at } = pending[0];
      try {
        await viewersApi.play(id, track, seconds, at);
      } catch (e) {
        if (e.status === 404) forgetIfMissing(e);
        if (e.status === 400 || e.status === 404) pending.shift(); // can't ever succeed
        else break; // offline: try later
        continue;
      }
      pending.shift();
      save(QUEUE_KEY, { items: pending });
      playsChanged();
    }
  } finally {
    save(QUEUE_KEY, { items: pending });
    flushing = false;
  }
}

const listeners = new Set();
export const onPlaysChanged = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const playsChanged = () => listeners.forEach((fn) => fn());

let current = { key: null, track: null, listened: 0, last: null, needed: 30, saved: false };

function record(track, seconds) {
  if (!profile.get().id) return;
  // The time marks this play: if the page closes before the reply arrives, it's
  // sent again next time, and the copy is recognised and skipped.
  pending.push({ track, seconds: Math.round(seconds), at: new Date().toISOString() });
  if (pending.length > 200) pending = pending.slice(-200);
  save(QUEUE_KEY, { items: pending });
  flush();
}

// Save the song being left, with how long it was really listened to.
function finish() {
  if (current.track && !current.saved && current.listened >= current.needed) {
    current.saved = true;
    // Private listening: nothing is kept or sent.
    if (isPrivate(current.track)) return;
    noteHeard(current.track); // for recommendations and Never Repeat (on this device)
    noteListen(current.track); // Memory Lane and Flow (on this device)
    record(current.track, current.listened);
  }
}

// Seconds of the current song heard so far (for "listening now").
export const listeningNow = () => (current.track ? { track: current.track, seconds: current.listened } : null);

player.subscribe(() => {
  const s = player.get();
  const track = s.queue[s.index];
  // A new song started (or the same one again from the start).
  const key = track ? `${s.index}:${track.id}` : null;
  const restarted = key === current.key && current.saved === false && s.time < 1 && current.listened > 5 && current.last > 5;
  if (key !== current.key || restarted) {
    finish();
    current = { key, track, listened: 0, last: s.time, needed: 30, saved: false };
    return;
  }
  if (!track || !s.playing) {
    current.last = s.time;
    return;
  }
  // Count real listening time, not jumps made by seeking.
  const step = s.time - (current.last ?? s.time);
  if (step > 0 && step < 2) current.listened += step;
  else if (step < 0 && s.time < 1 && current.listened >= current.needed) {
    finish(); // repeat-one: the song started over
    current = { ...current, listened: 0, saved: false };
  }
  current.last = s.time;
  current.needed = s.mode === 'preview' ? Math.min(25, (s.duration || 30) * 0.8) : 30;
});

// Leaving the page: save what's been heard of the current song.
addEventListener('pagehide', finish);
addEventListener('online', flush);
setTimeout(flush, 3000);
