// "Made for you" mixes, built on the server from what this viewer plays and likes.
import { createStore } from '../lib/store.js';
import { api } from '../lib/api.js';
import { library } from './library.js';
import { profile } from './profile.js';

export const mixes = createStore({ status: 'idle', list: [], viewer: null });

// Artists from liked songs help when the viewer hasn't played much yet.
function likedArtists() {
  const count = new Map();
  for (const t of library.get().liked) {
    const a = String(t.artist || '').split(/,|&/)[0].trim();
    if (a && !t.videoId) count.set(a, (count.get(a) || 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n]) => n);
}

let loading = null;
export function loadMixes(force = false) {
  const id = profile.get().id;
  if (!id) return Promise.resolve();
  const s = mixes.get();
  if (!force && s.viewer === id && s.status === 'ready') return Promise.resolve();
  if (loading) return loading;
  if (s.status !== 'ready' || s.viewer !== id) mixes.set({ status: 'loading', viewer: id });
  loading = api
    .mixes(id, likedArtists())
    .then((r) => mixes.set({ status: 'ready', list: r.mixes || [], viewer: id }))
    .catch(() => mixes.set({ status: mixes.get().list.length ? 'ready' : 'error' }))
    .finally(() => (loading = null));
  return loading;
}
