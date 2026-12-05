import { createStore } from '../lib/store.js';
import { zoom } from './settings.js';

export const ui = createStore({
  npOpen: false, // full-screen now playing (phones / tablets)
  npCollapsed: false, // side panel shrunk to a floating video (wide screens)
  npTab: 'playing',
  toasts: [],
  menu: null,
  popup: null, // "now playing" card shown when the song changes
  npFull: false, // full-screen now playing, opened by the listener
});

const isWide = () => matchMedia('(min-width: 1100px)').matches;

// Is the now-playing view on screen right now?
export const nowPlayingVisible = () => {
  const s = ui.get();
  return isWide() ? !s.npCollapsed : s.npOpen;
};

export function toast(text) {
  const id = Math.random().toString(36).slice(2);
  ui.set((s) => ({ toasts: [...s.toasts, { id, text }].slice(-3) }));
  setTimeout(() => ui.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 2600);
}

let popupTimer;
export function showSongPopup(track) {
  clearTimeout(popupTimer);
  ui.set({ popup: { track, key: Math.random() } });
  popupTimer = setTimeout(() => ui.set({ popup: null }), 4200);
}
export const hideSongPopup = () => ui.set({ popup: null });

export function openMenu(event, items) {
  event.preventDefault();
  event.stopPropagation();
  const r = event.currentTarget.getBoundingClientRect();
  const z = zoom(); // page zoom setting: convert screen pixels to page pixels
  const x = (event.clientX || r.left) / z;
  const y = (event.clientY || r.bottom) / z;
  ui.set({ menu: { x, y, items, key: Math.random() } });
}

export const closeMenu = () => ui.set({ menu: null });

// Show now playing: the side panel on wide screens, full screen on phones.
export const openNowPlaying = (tab = 'playing') =>
  ui.set(isWide() ? { npCollapsed: false, npTab: tab } : { npOpen: true, npTab: tab });

// Hide it: the side panel shrinks to a small floating video on wide screens.
// On phones the sheet first slides down (full effects: a soft spring; Light
// effects: a short plain slide), then it's removed.
export const closeNowPlaying = () => {
  if (ui.get().npFull) return exitFullscreen();
  if (isWide()) return ui.set({ npCollapsed: true, npOpen: false });
  const sheet = document.querySelector('.np.np--open');
  const root = document.documentElement;
  const still = root.classList.contains('no-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!sheet || still || !sheet.animate || sheet.dataset.closing) return closeNowPlayingNow();
  sheet.dataset.closing = '1';
  const lite = root.classList.contains('lite');
  const run = sheet.animate(
    [
      { transform: getComputedStyle(sheet).transform === 'none' ? 'translateY(0)' : getComputedStyle(sheet).transform, opacity: 1 },
      { transform: 'translateY(100%)', opacity: lite ? 1 : 0.6 },
    ],
    { duration: lite ? 170 : 300, easing: lite ? 'ease-in' : 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
  );
  const done = () => {
    delete sheet.dataset.closing;
    closeNowPlayingNow();
    // The sheet element is reused by React: drop the finished slide so it can open again.
    requestAnimationFrame(() => run.cancel());
  };
  run.onfinish = done;
  run.oncancel = () => delete sheet.dataset.closing;
};
// Hide it at once (after a drag has already moved the sheet away).
export const closeNowPlayingNow = () => ui.set(isWide() ? { npCollapsed: true, npOpen: false } : { npOpen: false });

// Leaving a page only closes the full-screen view, never the side panel.
export const closeSheet = () => ui.get().npOpen && !ui.get().npFull && ui.set({ npOpen: false });

/* ---------- Full screen "now playing" (the listener's choice) ---------- */

export function enterFullscreen() {
  ui.set({ npFull: true, npOpen: true, npTab: 'playing' });
  // Also hide the browser's own bars where allowed; the view works without it.
  document.documentElement.requestFullscreen?.().catch(() => {});
}

export function exitFullscreen() {
  ui.set({ npFull: false, npOpen: false });
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}

export const toggleFullscreen = () => (ui.get().npFull ? exitFullscreen() : enterFullscreen());

// Pressing Esc leaves the browser's full screen: leave Neevora's too.
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && ui.get().npFull) ui.set({ npFull: false, npOpen: false });
});

/* ---------- Neevora's own confirm / rename boxes ----------
   askConfirm({ title, message, confirm: 'Delete', danger: true }) -> true / false
   askText({ title, label, value, confirm: 'Save' })              -> text / null */
let answer = null;
function ask(dialog) {
  if (answer) answer(null); // only one at a time
  return new Promise((resolve) => {
    answer = (v) => {
      answer = null;
      ui.set({ dialog: null });
      resolve(v);
    };
    ui.set({ dialog: { ...dialog, key: Math.random() } });
  });
}
export const askConfirm = (d) => ask({ kind: 'confirm', ...d }).then(Boolean);
export const askText = (d) => ask({ kind: 'text', ...d });
export const answerDialog = (v) => answer?.(v);
