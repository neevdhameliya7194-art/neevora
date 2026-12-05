import { createStore, load, save } from '../lib/store.js';

// Everything the listener owns lives in the browser (localStorage).
const KEY = 'neevora.library';
export const library = createStore(load(KEY, { liked: [], playlists: [], recent: [], searches: [] }));
library.subscribe(() => save(KEY, library.get()));

export const likedSel = (id) => (s) => s.liked.some((t) => t.id === id);

export function toggleLike(track) {
  const { liked } = library.get();
  const has = liked.some((t) => t.id === track.id);
  // likedAt: when it was liked (smart playlists: "Liked this month").
  library.set({ liked: has ? liked.filter((t) => t.id !== track.id) : [{ ...track, likedAt: Date.now() }, ...liked] });
  return !has;
}

export function pushRecent(track) {
  const { recent } = library.get();
  library.set({ recent: [track, ...recent.filter((t) => t.id !== track.id)].slice(0, 40) });
}

export function addSearch(q) {
  const term = q.trim();
  if (term.length < 2) return;
  const { searches } = library.get();
  library.set({ searches: [term, ...searches.filter((s) => s.toLowerCase() !== term.toLowerCase())].slice(0, 10) });
}

export function clearSearches() {
  library.set({ searches: [] });
}

export function createPlaylist(name) {
  const { playlists } = library.get();
  const id = Date.now().toString(36);
  library.set({
    playlists: [...playlists, { id, name: name || `My Playlist #${playlists.length + 1}`, tracks: [], created: Date.now() }],
  });
  return id;
}

// Shared playlists (state/shared.js) send each change to the cloud from here.
export const playlistHooks = { added: null, removed: null, renamed: null, allowAdd: null };

const updatePlaylist = (id, fn) =>
  library.set((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, ...fn(p) } : p)) }));

// true: added;  false: already there;  'readonly': a shared playlist this link can't change
export function addToPlaylist(id, track) {
  const p = library.get().playlists.find((x) => x.id === id);
  if (!p || p.tracks.some((t) => t.id === track.id)) return false;
  if (playlistHooks.allowAdd && !playlistHooks.allowAdd(p)) return 'readonly';
  updatePlaylist(id, (pl) => ({ tracks: [...pl.tracks, track] }));
  playlistHooks.added?.(p, track);
  return true;
}

export function removeFromPlaylist(id, index) {
  const p = library.get().playlists.find((x) => x.id === id);
  const track = p?.tracks[index];
  if (p?.shared && playlistHooks.allowAdd && !playlistHooks.allowAdd(p)) return;
  updatePlaylist(id, (pl) => ({ tracks: pl.tracks.filter((_, i) => i !== index) }));
  if (p && track) playlistHooks.removed?.(p, track);
}

export function renamePlaylist(id, name) {
  if (!name.trim()) return;
  const p = library.get().playlists.find((x) => x.id === id);
  updatePlaylist(id, () => ({ name: name.trim() }));
  if (p && p.name !== name.trim()) playlistHooks.renamed?.(p, name.trim());
}

/* ---------- Back up / restore (move your library to another device) ---------- */

export function exportLibrary() {
  const { liked, playlists } = library.get();
  const data = { app: 'neevora', version: 1, exported: new Date().toISOString(), liked, playlists };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `neevora-library-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return { liked: liked.length, playlists: playlists.length };
}

const isTrack = (t) => t && typeof t.id === 'string' && typeof t.title === 'string';

// Adds the backup to what's already here; nothing existing is removed.
export async function importLibrary(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error("That file isn't a Neevora backup");
  }
  if (data?.app !== 'neevora' || !Array.isArray(data.liked) || !Array.isArray(data.playlists)) {
    throw new Error("That file isn't a Neevora backup");
  }
  const s = library.get();
  const likedIds = new Set(s.liked.map((t) => t.id));
  const newLiked = data.liked.filter(isTrack).filter((t) => !likedIds.has(t.id));
  const playlistIds = new Set(s.playlists.map((p) => p.id));
  const newPlaylists = data.playlists
    .filter((p) => p && typeof p.name === 'string' && Array.isArray(p.tracks))
    .filter((p) => !playlistIds.has(p.id))
    .map((p) => ({ id: String(p.id || Date.now().toString(36)), name: p.name.slice(0, 80), tracks: p.tracks.filter(isTrack), created: p.created || Date.now() }));
  library.set({ liked: [...s.liked, ...newLiked], playlists: [...s.playlists, ...newPlaylists] });
  return { liked: newLiked.length, playlists: newPlaylists.length };
}

/* ---------- The listener's own YouTube playlists ---------- */

// "https://youtube.com/playlist?list=PL..." (or a video link with &list=, or the bare id) -> id.
// A link to a single song (YouTube's Share button on a song, or a song playing
// in a Mix, which has no Share button of its own) -> that song's Mix ("RD" + id).
export function ytPlaylistId(text) {
  const t = String(text || '').trim();
  const m = /[?&]list=([\w-]+)/.exec(t) || /^([\w-]{12,64})$/.exec(t);
  if (m) return m[1];
  const v = /[?&]v=([\w-]{11})/.exec(t) || /youtu\.be\/([\w-]{11})/.exec(t) || /youtube\.com\/(?:shorts|live|embed)\/([\w-]{11})/.exec(t) || /^([\w-]{11})$/.exec(t);
  return v ? 'RD' + v[1] : null;
}

// A YouTube Mix saved to Your Library: its songs as they are right now (a Mix
// keeps changing on YouTube; "Update" fetches a fresh one).
async function importYtMix(ytId) {
  const { mixTracks } = await import('../lib/ytmix.js');
  const seed = /^RD([\w-]{11})$/.exec(ytId)?.[1] || null;
  const tracks = await mixTracks(ytId, seed);
  const existing = library.get().playlists.find((p) => p.yt?.id === ytId);
  const yt = { id: ytId, mix: true, channel: 'YouTube Mix', cover: tracks[0]?.artwork || null, synced: Date.now() };
  if (existing) {
    updatePlaylist(existing.id, () => ({ tracks, yt }));
    return { id: existing.id, count: tracks.length, updated: true };
  }
  const id = Date.now().toString(36);
  const name = `Mix – ${tracks[0]?.title || 'YouTube'}`.slice(0, 80);
  library.set((s) => ({ playlists: [...s.playlists, { id, name, tracks, created: Date.now(), yt }] }));
  return { id, count: tracks.length, updated: false };
}

// Copies a public or unlisted YouTube playlist, or a YouTube Mix, into Your
// Library (or refreshes it if it's already there). Returns the library playlist's id.
export async function importYtPlaylist(text) {
  const ytId = ytPlaylistId(text);
  if (!ytId) throw new Error("That isn't a YouTube link. Copy the playlist's link, a Mix's link from the address bar, or any song's link (for its Mix).");
  if (/^(LL|WL|LM)$/.test(ytId)) throw new Error('Liked videos and Watch later are private on YouTube. Save those songs to a new playlist set to Public or Unlisted, then paste its link.');
  if (/^RD/.test(ytId)) return importYtMix(ytId);
  const { api } = await import('../lib/api.js');
  const r = await api.ytPlaylist(ytId);
  if (!r.tracks.length) throw new Error("None of this playlist's songs can be played outside YouTube");
  const existing = library.get().playlists.find((p) => p.yt?.id === ytId);
  const yt = { id: ytId, channel: r.playlist.channel, cover: r.playlist.cover, synced: Date.now() };
  if (existing) {
    updatePlaylist(existing.id, () => ({ tracks: r.tracks, yt }));
    return { id: existing.id, count: r.tracks.length, updated: true };
  }
  const id = Date.now().toString(36);
  library.set((s) => ({ playlists: [...s.playlists, { id, name: r.playlist.title.slice(0, 80), tracks: r.tracks, created: Date.now(), yt }] }));
  return { id, count: r.tracks.length, updated: false };
}

export function deletePlaylist(id) {
  library.set((s) => ({ playlists: s.playlists.filter((p) => p.id !== id) }));
}
