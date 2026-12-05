// Shared (collaborative) playlists, kept in Neevora's free cloud helper
// (worker/src/shared.js). A playlist in Your Library becomes shared when its
// owner shares it; friends join with the link or QR code and can add and
// remove songs. The cloud copy is the real one: Neevora refreshes it whenever
// the playlist is open, and sends every change straight away.
import { CLOUD } from '../lib/community.js';
import { library, playlistHooks } from './library.js';
import { profile } from './profile.js';
import { toast } from './ui.js';

export const hasShared = () => Boolean(CLOUD);
const OFFLINE = "Can't reach Neevora's cloud right now. Check your internet connection.";

async function call(method, path, body, key) {
  let res;
  try {
    res = await fetch(CLOUD + '/shared' + path, {
      method,
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'X-Edit-Key': key } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error(OFFLINE), { offline: true });
  }
  const data = await res.json().catch(() => ({}));
  // An older cloud helper that doesn't know shared playlists yet.
  if (res.status === 404 && data.error === 'Unknown endpoint') throw Object.assign(new Error("Shared playlists aren't switched on in Neevora's cloud yet."), { status: 503 });
  if (!res.ok) throw Object.assign(new Error(data.error || `Shared playlists: error ${res.status}`), { status: res.status });
  return data;
}

const firstName = () => String(profile.get().name || '').split(' ')[0].slice(0, 40);
export const shareLink = (s) => `${CLOUD}/join/${s.id}?k=${s.key}`;
export const localId = (sharedId) => 'sh-' + sharedId;

// The cloud's version replaces the songs here (keeping the local name for members).
function apply(localPlaylistId, remote) {
  library.set((s) => ({
    playlists: s.playlists.map((p) =>
      p.id === localPlaylistId ? { ...p, name: remote.name, tracks: remote.tracks, shared: { ...p.shared, version: remote.version, updated: remote.updated } } : p,
    ),
  }));
}

/* ---------- Sharing and joining ---------- */

export async function sharePlaylist(id) {
  const p = library.get().playlists.find((x) => x.id === id);
  if (!p) throw new Error("This playlist doesn't exist anymore");
  if (p.shared) return p.shared;
  const local = p.tracks.filter((t) => /^(up|loc):/.test(t.id)).length;
  const r = await call('POST', '', { name: p.name, by: firstName(), tracks: p.tracks });
  const sharedInfo = { id: r.id, key: r.key, owner: r.owner, version: r.playlist.version };
  library.set((s) => ({ playlists: s.playlists.map((x) => (x.id === id ? { ...x, shared: sharedInfo, tracks: r.playlist.tracks } : x)) }));
  if (local) toast(`${local} song${local === 1 ? '' : 's'} stored on this device can't be shared, so they were left out`);
  return sharedInfo;
}

export async function joinPlaylist(sharedId, key) {
  const existing = library.get().playlists.find((p) => p.shared?.id === sharedId);
  const remote = await call('GET', '/' + sharedId);
  if (existing) {
    // Joined before: keep it, and take the "add songs" key if this link has one.
    if (key && !existing.shared.key) library.set((s) => ({ playlists: s.playlists.map((p) => (p.id === existing.id ? { ...p, shared: { ...p.shared, key } } : p)) }));
    apply(existing.id, remote);
    return existing.id;
  }
  const id = localId(sharedId);
  library.set((s) => ({
    playlists: [...s.playlists, { id, name: remote.name, tracks: remote.tracks, created: Date.now(), shared: { id: sharedId, key: key || null, member: true, version: remote.version } }],
  }));
  return id;
}

// Fresh songs from the cloud (when the playlist is opened, and every little while it's open).
export async function refreshShared(id) {
  const p = library.get().playlists.find((x) => x.id === id);
  if (!p?.shared) return;
  try {
    const remote = await call('GET', '/' + p.shared.id);
    if (remote.version !== p.shared.version || remote.tracks.length !== p.tracks.length) apply(id, remote);
  } catch (e) {
    if (e.status === 404) {
      library.set((s) => ({ playlists: s.playlists.map((x) => (x.id === id ? { ...x, shared: { ...x.shared, gone: true } } : x)) }));
    }
  }
}

export const canEdit = (p) => Boolean(p?.shared && (p.shared.owner || p.shared.key) && !p.shared.gone);

// The owner deleting it: it's gone for everyone.
export async function deleteShared(p) {
  if (p?.shared?.owner) await call('DELETE', '/' + p.shared.id, null, p.shared.owner).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
}

/* ---------- Changes made in Your Library go to the cloud ---------- */

const keyOf = (p) => p.shared.owner || p.shared.key;
playlistHooks.added = (p, track) => {
  if (!canEdit(p)) return;
  call('POST', `/${p.shared.id}/songs`, { track, by: firstName() }, keyOf(p))
    .then((remote) => apply(p.id, remote))
    .catch((e) => toast(e.message));
};
playlistHooks.removed = (p, track) => {
  if (!canEdit(p)) return;
  call('DELETE', `/${p.shared.id}/songs/${encodeURIComponent(track.id)}`, null, keyOf(p))
    .then((remote) => apply(p.id, remote))
    .catch((e) => toast(e.message));
};
playlistHooks.renamed = (p, name) => {
  if (!p.shared?.owner) return;
  call('PATCH', '/' + p.shared.id, { name }, p.shared.owner).catch((e) => toast(e.message));
};
// Others can only add to it with the link that has the key.
playlistHooks.allowAdd = (p) => !p.shared || canEdit(p);
