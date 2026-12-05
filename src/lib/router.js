import { useSyncExternalStore } from 'react';

// Hash-based routing: #/album/123, #/search?q=arijit
// Each page change tells the CSS how to animate the new page (html[data-nav]):
//   tab      switching between the main tabs (fade through)
//   forward  opening something: album, artist, library… (slides in from the right)
//   back     going back up (slides in from the left)
const listeners = new Set();
let lastPath = location.hash.split('?')[0];
const TABS = ['#/', '#/search', '#/radios', '#/community', '#/playlists', '#/library', '#/profile', '#/settings'];
const isTab = (p) => TABS.includes(p || '#/');
// Pages visited, to tell "back" (returning to the page before) from "forward".
const trail = [lastPath];
function direction(from, to) {
  if (trail.length > 1 && trail[trail.length - 2] === to) {
    trail.pop();
    return isTab(from) && isTab(to) ? 'tab' : 'back';
  }
  trail.push(to);
  if (trail.length > 50) trail.shift();
  return isTab(from) && isTab(to) ? 'tab' : 'forward';
}

window.addEventListener('hashchange', () => {
  const path = location.hash.split('?')[0];
  if (path !== lastPath) document.documentElement.dataset.nav = direction(lastPath, path);
  lastPath = path;
  listeners.forEach((cb) => cb());
});
const subscribe = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function useHash() {
  return useSyncExternalStore(subscribe, () => location.hash);
}

export function parseHash(hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [p, q = ''] = raw.split('?');
  return {
    parts: p.split('/').filter(Boolean).map(decodeURIComponent),
    query: new URLSearchParams(q),
  };
}

export const go = (path) => {
  location.hash = path;
};

export function replace(path) {
  history.replaceState(history.state, '', '#' + path);
}

// Go to another page in place of this one (Back skips this page), e.g. a
// shared-playlist link moving on to the playlist once it's added.
export function redirect(path) {
  history.replaceState(history.state, '', '#' + path);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
