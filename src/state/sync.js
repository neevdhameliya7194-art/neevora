// Neevora Anywhere: keeps a signed-in listener's own data in step across their
// devices, through the free Cloudflare Worker (worker/src/sync.js).
//
// Local first: everything lives on the device and works offline; syncing just
// merges with the copy in the cloud now and then. Conflicts are merged, not
// lost: liked songs, playlists and capsules merge item by item (the newer
// change to each wins, deletions included); settings-like data keeps the
// newest copy. Never synced: song audio, the Private Vault, listening history.
import { createStore, load, save } from '../lib/store.js';
import { CLOUD } from '../lib/community.js';
import { settings } from './settings.js';
import { library } from './library.js';
import { signals } from './signals.js';
import { journeys } from './journeys.js';
import { capsules, scheduleAll } from './capsules.js';
import { player } from './player.js';
import { profile } from './profile.js';
import { slim } from './history.js';
import { smart } from './smart.js';

// Music Passport was removed: its saved data on this device goes too.
try {
  localStorage.removeItem('neevora.passport');
} catch {
  /* storage unavailable */
}

export const KINDS = ['library', 'prefs', 'hidden', 'journeys', 'capsules', 'smart', 'position'];
// Settings that follow the listener (data and sound settings stay per device).
const PREF_KEYS = ['discovery', 'flowTime', 'flowSlots', 'langs', 'neverRepeat', 'neverRepeatDays', 'noExplicit', 'autoplay', 'fade', 'gapless', 'doctorAuto', 'doctorRemixes', 'videoPref', 'country', 'accent', 'songPopup', 'lyricsSize'];

const META_KEY = 'neevora.syncmeta';
const blank = { versions: {}, dirty: {}, likedAt: {}, likedGone: {}, plAt: {}, plGone: {}, at: {}, device: Math.random().toString(36).slice(2, 10) };
const meta = load(META_KEY, blank);
for (const k of Object.keys(blank)) if (meta[k] == null) meta[k] = blank[k];
const keepMeta = () => save(META_KEY, meta);

// For the Settings screen.
export const syncState = createStore({ busy: false, last: meta.last || 0, error: null, remotePosition: null });

const enabled = () => settings.get().sync !== false && Boolean(profile.get().account) && Boolean(CLOUD);

/* ---------- Noticing local changes ---------- */

let applying = false; // changes coming from the cloud aren't new local changes
const touch = (kind) => {
  if (applying) return;
  meta.dirty[kind] = true;
  meta.at[kind] = Date.now();
  keepMeta();
  soon();
};

let prevLib = library.get();
library.subscribe(() => {
  const s = library.get();
  if (s.liked === prevLib.liked && s.playlists === prevLib.playlists) return;
  if (!applying) {
    const now = Date.now();
    const before = new Set(prevLib.liked.map((t) => t.id));
    const after = new Set(s.liked.map((t) => t.id));
    for (const id of after) if (!before.has(id)) (meta.likedAt[id] = now), delete meta.likedGone[id];
    for (const id of before) if (!after.has(id)) meta.likedGone[id] = now;
    const old = new Map(prevLib.playlists.map((p) => [p.id, p]));
    for (const p of s.playlists) if (old.get(p.id) !== p) (meta.plAt[p.id] = now), delete meta.plGone[p.id];
    for (const id of old.keys()) if (!s.playlists.some((p) => p.id === id)) meta.plGone[id] = now;
  }
  prevLib = s;
  touch('library');
});
let prevPrefs = JSON.stringify(PREF_KEYS.map((k) => settings.get()[k]));
settings.subscribe(() => {
  const now = JSON.stringify(PREF_KEYS.map((k) => settings.get()[k]));
  if (now === prevPrefs) return;
  prevPrefs = now;
  touch('prefs');
});
let prevHidden = [signals.get().hidden, signals.get().prefs];
signals.subscribe(() => {
  const s = signals.get();
  if (s.hidden === prevHidden[0] && s.prefs === prevHidden[1]) return;
  prevHidden = [s.hidden, s.prefs];
  touch('hidden');
});
journeys.subscribe(() => touch('journeys'));
capsules.subscribe(() => touch('capsules'));
smart.subscribe(() => touch('smart'));
let lastPos = 0;
player.subscribe(() => {
  const s = player.get();
  if (!s.playing || Date.now() - lastPos < 60000 || s.queue[s.index]?.vault) return;
  lastPos = Date.now();
  touch('position');
});

/* ---------- What's sent ---------- */

function snapshot(kind) {
  switch (kind) {
    case 'library': {
      const { liked, playlists } = library.get();
      return {
        liked: liked.filter((t) => !t.vault).map((t) => ({ t: slim(t), at: meta.likedAt[t.id] || 1 })),
        likedGone: meta.likedGone,
        playlists: playlists.filter((p) => !p.shared).map((p) => ({ ...p, tracks: p.tracks.map(slim), at: meta.plAt[p.id] || p.created || 1 })),
        plGone: meta.plGone,
      };
    }
    case 'prefs':
      return { at: meta.at.prefs || 1, values: Object.fromEntries(PREF_KEYS.map((k) => [k, settings.get()[k]]).filter(([, v]) => v !== undefined)) };
    case 'hidden':
      return { at: meta.at.hidden || 1, hidden: signals.get().hidden, prefs: signals.get().prefs };
    case 'journeys':
      return { at: meta.at.journeys || 1, favorites: journeys.get().favorites, last: journeys.get().last };
    case 'capsules':
      return { items: capsules.get().items, gone: capsules.get().gone };
    case 'smart':
      return { items: smart.get().items, gone: smart.get().gone || {} };
    case 'position': {
      const s = player.get();
      const t = s.queue[s.index];
      if (!t || t.vault) return null;
      const from = Math.max(0, s.index - 20);
      return { at: Date.now(), device: meta.device, queue: s.queue.slice(from, from + 120).filter((x) => !x.vault).map(slim), index: s.index - from, time: Math.floor(s.time), source: s.source || null, title: t.title, artist: t.artist };
    }
  }
  return null;
}

/* ---------- Merging (exported for tests) ---------- */

// Item lists: each item's newest change wins; a deletion newer than the item removes it.
export function mergeItems(a = [], b = [], goneA = {}, goneB = {}, idOf, atOf) {
  const gone = { ...goneA };
  for (const [id, t] of Object.entries(goneB)) gone[id] = Math.max(gone[id] || 0, t);
  const map = new Map();
  for (const x of [...a, ...b]) {
    const id = idOf(x);
    const had = map.get(id);
    if (!had || atOf(x) > atOf(had)) map.set(id, x);
  }
  const items = [...map.values()].filter((x) => !(gone[idOf(x)] >= atOf(x)));
  for (const x of items) delete gone[idOf(x)];
  return { items, gone };
}

export function merge(kind, local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  switch (kind) {
    case 'library': {
      const liked = mergeItems(local.liked, remote.liked, local.likedGone, remote.likedGone, (x) => x.t.id, (x) => x.at);
      const pls = mergeItems(local.playlists, remote.playlists, local.plGone, remote.plGone, (x) => x.id, (x) => x.at);
      return { liked: liked.items.sort((x, y) => y.at - x.at), likedGone: liked.gone, playlists: pls.items.sort((x, y) => (x.created || 0) - (y.created || 0)), plGone: pls.gone };
    }
    case 'capsules': {
      const m = mergeItems(local.items, remote.items, local.gone, remote.gone, (x) => x.id, (x) => x.updated || x.created || 0);
      return { items: m.items.sort((x, y) => y.created - x.created), gone: m.gone };
    }
    case 'smart': {
      const m = mergeItems(local.items, remote.items, local.gone, remote.gone, (x) => x.id, (x) => x.updated || x.created || 0);
      return { items: m.items.sort((x, y) => (x.created || 0) - (y.created || 0)), gone: m.gone };
    }
    case 'position':
      return remote;
    default:
      return (remote.at || 0) > (local.at || 0) ? remote : local;
  }
}

function apply(kind, data) {
  if (!data) return;
  applying = true;
  try {
    switch (kind) {
      case 'library': {
        meta.likedAt = Object.fromEntries(data.liked.map((x) => [x.t.id, x.at]));
        meta.likedGone = data.likedGone || {};
        meta.plAt = Object.fromEntries(data.playlists.map((p) => [p.id, p.at]));
        meta.plGone = data.plGone || {};
        const shared = library.get().playlists.filter((p) => p.shared);
        // When each song was liked travels as `at` (the song itself is slimmed), for "Liked this month".
        const had = new Map(library.get().liked.map((t) => [t.id, t.likedAt]));
        const withDate = (x) => {
          const at = x.at > 1 ? x.at : had.get(x.t.id);
          return at ? { ...x.t, likedAt: at } : x.t;
        };
        library.set({ liked: data.liked.map(withDate), playlists: [...data.playlists.map(({ at, ...p }) => p), ...shared] }); // eslint-disable-line no-unused-vars
        prevLib = library.get();
        break;
      }
      case 'prefs':
        meta.at.prefs = data.at;
        settings.set(Object.fromEntries(Object.entries(data.values || {}).filter(([k]) => PREF_KEYS.includes(k))));
        prevPrefs = JSON.stringify(PREF_KEYS.map((k) => settings.get()[k]));
        break;
      case 'hidden':
        meta.at.hidden = data.at;
        signals.set({ hidden: data.hidden || signals.get().hidden, prefs: data.prefs || signals.get().prefs });
        prevHidden = [signals.get().hidden, signals.get().prefs];
        break;
      case 'journeys':
        meta.at.journeys = data.at;
        journeys.set({ favorites: data.favorites || [], last: data.last || {} });
        break;
      case 'capsules':
        capsules.set({ items: data.items || [], gone: data.gone || {} });
        scheduleAll();
        break;
      case 'smart':
        smart.set({ items: data.items || [], gone: data.gone || {} });
        break;
      case 'position':
        // Another device's spot: offered on Home ("Continue from your other device"), never forced.
        if (data.device !== meta.device) syncState.set({ remotePosition: data });
        break;
    }
  } finally {
    applying = false;
    keepMeta();
  }
}

/* ---------- Talking to the cloud ---------- */

async function call(action, body) {
  const { idToken } = await import('../lib/firebase.js');
  const token = await idToken();
  if (!token) throw Object.assign(new Error('Please sign in again to sync'), { status: 401 });
  const res = await fetch(CLOUD + '/sync/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token, ...body }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Sync failed'), { status: res.status, row: data.row });
  return data;
}

let running = null;
export function syncNow() {
  if (!enabled()) return Promise.resolve(false);
  if (navigator.onLine === false) return Promise.resolve(false);
  if (running) return running;
  running = (async () => {
    syncState.set({ busy: true, error: null });
    // A different account on this device (or the first sync): start its versions
    // from scratch and send everything here, merged with what the cloud has.
    const uid = profile.get().account?.uid;
    if (meta.uid !== uid || !meta.last) {
      meta.uid = uid;
      meta.versions = {};
      markAllDirty();
    }
    try {
      const { rows } = await call('pull', { have: meta.versions });
      for (const [kind, row] of Object.entries(rows || {})) {
        if (!KINDS.includes(kind)) continue;
        const local = meta.dirty[kind] ? snapshot(kind) : null;
        const merged = merge(kind, local, row.data);
        apply(kind, merged);
        meta.versions[kind] = row.version;
        meta.dirty[kind] = Boolean(local) && kind !== 'position' && JSON.stringify(merged) !== JSON.stringify(row.data);
      }
      for (const kind of KINDS) {
        if (!meta.dirty[kind]) continue;
        const data = snapshot(kind);
        if (!data) {
          meta.dirty[kind] = false;
          continue;
        }
        try {
          const r = await call('push', { kind, base: meta.versions[kind] || 0, data });
          meta.versions[kind] = r.version;
          meta.dirty[kind] = false;
        } catch (e) {
          // A cloud that doesn't know this kind of data yet: skip it until it does.
          if (e.status === 400 && /unknown kind/i.test(e.message || '')) {
            meta.dirty[kind] = false;
            continue;
          }
          if (e.status !== 409 || !e.row) throw e;
          // Saved on another device meanwhile: merge with that and save again.
          const merged = merge(kind, snapshot(kind), e.row.data);
          apply(kind, merged);
          const r = await call('push', { kind, base: e.row.version, data: kind === 'position' ? snapshot(kind) : merged });
          meta.versions[kind] = r.version;
          meta.dirty[kind] = false;
        }
      }
      meta.last = Date.now();
      syncState.set({ last: meta.last });
      return true;
    } catch (e) {
      syncState.set({ error: e.status === 404 ? 'Sync is not available on the Neevora cloud yet.' : e.message });
      return false;
    } finally {
      keepMeta();
      syncState.set({ busy: false });
      running = null;
    }
  })();
  return running;
}

let timer;
function soon() {
  clearTimeout(timer);
  if (enabled()) timer = setTimeout(syncNow, 15000);
}

// When Neevora opens, comes back to the screen, or before it's put away.
let lastVisible = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastVisible > 2 * 60 * 1000) {
    lastVisible = Date.now();
    syncNow();
  } else if (document.visibilityState === 'hidden' && Object.values(meta.dirty).some(Boolean)) syncNow();
});
addEventListener('online', () => setTimeout(syncNow, 3000));
export function startSync() {
  lastVisible = Date.now();
  setTimeout(syncNow, 1500);
}

// Turning sync on sends everything this device has.
export function markAllDirty() {
  for (const k of KINDS) meta.dirty[k] = true;
  keepMeta();
}

export async function exportCloudData() {
  const { rows } = await call('export', {});
  return rows;
}

export async function deleteCloudData() {
  await call('delete', {});
  meta.versions = {};
  keepMeta();
}

// "Continue from your other device": play that queue from that spot.
export async function continueRemote() {
  const p = syncState.get().remotePosition;
  if (!p?.queue?.length) return;
  const { playList, player: pl } = await import('./player.js');
  playList(p.queue, Math.max(0, Math.min(p.index, p.queue.length - 1)), p.source || 'synced');
  if (p.time > 5) setTimeout(() => import('./player.js').then((m) => pl.get().index >= 0 && m.seek(p.time)), 2500);
  syncState.set({ remotePosition: null });
}
export const dismissRemote = () => syncState.set({ remotePosition: null });
