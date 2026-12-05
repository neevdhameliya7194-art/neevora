// Visual effects that suit the device. Strong phones and computers get every
// effect; weak ones (little memory, few cores, Data Saver, "reduce motion", or
// frames that arrive too slowly) get a light version: no glass blur, no
// drifting background, no 3D tilt. The music and every screen work the same.
// Settings → Display → Visual effects: Auto (default), Full or Light.
import { createStore } from './store.js';
import { settings } from '../state/settings.js';

const KEY = 'neevora.perf';
const DAY = 24 * 60 * 60 * 1000;
const root = document.documentElement;

function readSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    return s && Date.now() - s.at < 7 * DAY ? s : null;
  } catch {
    return null;
  }
}

// What the device says about itself.
function deviceHint() {
  const mem = navigator.deviceMemory || 8; // GB (Chrome and Android only)
  const cores = navigator.hardwareConcurrency || 8;
  const touch = matchMedia('(pointer: coarse)').matches;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 'your device asks for less motion';
  if (navigator.connection?.saveData) return 'Data Saver is on';
  if (mem <= 2) return 'this device has little memory';
  if (touch && (mem <= 3 || cores <= 4)) return 'this phone is a lighter model';
  return null;
}

const saved = readSaved();
export const perf = createStore({
  auto: saved?.reason || deviceHint(), // why Auto chose Light (null = Full)
  lite: false,
});

function apply() {
  const choice = settings.get().effects || 'full';
  const lite = choice === 'lite' || (choice === 'auto' && Boolean(perf.get().auto));
  if (lite !== perf.get().lite) perf.set({ lite });
  root.classList.toggle('lite', lite);
}
apply();
settings.subscribe(apply);
perf.subscribe(() => root.classList.toggle('lite', perf.get().lite));

// A short check a few seconds after opening: if frames come slowly while the
// screen is idle, Auto switches to Light (and remembers that for a week).
function probe() {
  if (perf.get().auto || document.visibilityState !== 'visible') return;
  const times = [];
  let last = performance.now();
  const step = (t) => {
    times.push(t - last);
    last = t;
    if (times.length < 120) return requestAnimationFrame(step);
    const slow = times.filter((d) => d > 26).length / times.length;
    if (slow > 0.3) {
      const reason = 'the screen was updating slowly';
      perf.set({ auto: reason });
      try {
        localStorage.setItem(KEY, JSON.stringify({ reason, at: Date.now() }));
      } catch {
        /* private mode */
      }
      apply();
    }
  };
  requestAnimationFrame(step);
}
if (!saved) setTimeout(probe, 4000);

// Forget the measurement (e.g. after switching to Full and back to Auto).
export function remeasure() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  perf.set({ auto: deviceHint() });
  apply();
  setTimeout(probe, 1500);
}
