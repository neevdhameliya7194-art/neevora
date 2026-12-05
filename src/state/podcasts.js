// Podcasts the listener follows, kept on this device (localStorage
// "neevora.podcasts"). Android Auto reads this list too, so its shape stays:
//   { follows: [{ id, title, author, artwork, feed }] }   newest follow first
import { createStore, load, save } from '../lib/store.js';

const KEY = 'neevora.podcasts';
const MAX = 200;

const tidy = (p) => ({
  id: String(p.id),
  title: String(p.title || 'Podcast').slice(0, 200),
  author: String(p.author || '').slice(0, 120),
  artwork: typeof p.artwork === 'string' && /^https:\/\//.test(p.artwork) ? p.artwork : null,
  feed: typeof p.feed === 'string' && /^https?:\/\//.test(p.feed) ? p.feed : null,
});

const saved = load(KEY, { follows: [] });
export const podcasts = createStore({ follows: Array.isArray(saved.follows) ? saved.follows.filter((p) => p?.id).map(tidy) : [] });
podcasts.subscribe(() => save(KEY, { follows: podcasts.get().follows }));

export const isFollowing = (id) => podcasts.get().follows.some((p) => p.id === String(id));

export function follow(p) {
  if (!p?.id) return;
  const item = tidy(p);
  podcasts.set((s) => ({ follows: [item, ...s.follows.filter((x) => x.id !== item.id)].slice(0, MAX) }));
}

export function unfollow(id) {
  podcasts.set((s) => ({ follows: s.follows.filter((x) => x.id !== String(id)) }));
}

// Following already: keep the saved details fresh (a new picture or feed address).
export function refreshFollow(p) {
  if (!p?.id || !isFollowing(p.id)) return;
  const item = tidy(p);
  const old = podcasts.get().follows.find((x) => x.id === item.id);
  if (old && old.title === item.title && old.artwork === item.artwork && old.feed === item.feed && old.author === item.author) return;
  podcasts.set((s) => ({ follows: s.follows.map((x) => (x.id === item.id ? { ...item, feed: item.feed || x.feed, artwork: item.artwork || x.artwork } : x)) }));
}

// Returns true when now following.
export function toggleFollow(p) {
  if (isFollowing(p.id)) {
    unfollow(p.id);
    return false;
  }
  follow(p);
  return true;
}
