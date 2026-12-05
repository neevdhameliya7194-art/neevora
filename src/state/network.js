// Connection and data use: Network Rescue and the Data Saver Guardian.
//
// Connection type: in the Android app, Android tells us (Wi-Fi, mobile data,
// metered); in a browser, navigator.connection where it exists, else unknown.
//
// Data used this month, kept apart honestly:
//   measured   bytes Android's player really downloaded (Audius, Community…)
//   estimated  YouTube video, 30-second previews and songs the web page plays
//              itself, worked out from listening time (a browser can't count
//              bytes for other sites' players).
import { createStore, load, save } from '../lib/store.js';
import { NativeAudio } from '../lib/nativeAudio.js';
import { settings } from './settings.js';

export const net = createStore({
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  type: 'unknown', // wifi | cellular | ethernet | other | none | unknown
  metered: null,
  source: 'browser',
});
const fromBrowser = () => {
  const c = navigator.connection;
  const t = c?.type;
  net.set({
    online: navigator.onLine !== false,
    type: t === 'wifi' || t === 'ethernet' || t === 'cellular' ? t : t === 'none' ? 'none' : net.get().source === 'android' ? net.get().type : 'unknown',
    metered: c?.saveData ? true : net.get().metered,
  });
};
addEventListener('online', fromBrowser);
addEventListener('offline', fromBrowser);
navigator.connection?.addEventListener?.('change', fromBrowser);

if (NativeAudio?.network) {
  const apply = (n) =>
    n &&
    net.set({
      online: n.connected !== false,
      type: n.connected === false ? 'none' : n.type || (n.wifi ? 'wifi' : n.cellular ? 'cellular' : 'other'),
      metered: Boolean(n.metered),
      source: 'android',
    });
  NativeAudio.network().then(apply).catch(() => {});
  NativeAudio.addListener?.('network', apply)?.catch?.(() => {});
}

export const onMobileData = () => net.get().type === 'cellular';

/* ---------- Estimated use (this device) ---------- */

const MB = 1024 * 1024;
// Rough bytes per second of listening, labelled as estimates in the app.
export const RATES = {
  yt: 0.5 * MB, // YouTube's player (video picture included; YouTube picks the quality)
  preview: (256 * 1024) / 8, // Apple's 30-second previews (~256 kbps AAC)
  own: (320 * 1024) / 8, // a song file the web page plays itself (up to 320 kbps)
};
const month = () => new Date().toISOString().slice(0, 7);
const KEY = 'neevora.datause';
export const dataUse = createStore(load(KEY, { month: month(), est: { wifi: 0, mobile: 0 }, prev: null, warned: 0 }));
dataUse.subscribe(() => save(KEY, dataUse.get()));
function rollMonth() {
  const d = dataUse.get();
  if (d.month !== month()) dataUse.set({ month: month(), est: { wifi: 0, mobile: 0 }, prev: { month: d.month, est: d.est }, warned: 0 });
}

// Adds an estimate for `seconds` of listening in this mode.
export function addEstimate(mode, seconds) {
  const rate = RATES[mode];
  if (!rate || !(seconds > 0)) return;
  rollMonth();
  const where = onMobileData() ? 'mobile' : 'wifi';
  const d = dataUse.get();
  dataUse.set({ est: { ...d.est, [where]: d.est[where] + rate * seconds } });
  if (where === 'mobile') checkBudget();
}

/* ---------- Measured use (Android's player) ---------- */

export const measured = createStore({ month: null, wifi: 0, mobile: 0, available: Boolean(NativeAudio?.usage) });
export function refreshMeasured() {
  if (!NativeAudio?.usage) return Promise.resolve();
  return NativeAudio.usage()
    .then((u) => measured.set({ month: u.month, wifi: u.wifi || 0, mobile: u.mobile || 0, previous: u.previous || null, available: true }))
    .catch(() => measured.set({ available: false }));
}
refreshMeasured();
setInterval(refreshMeasured, 60 * 1000);

export function resetDataUse() {
  dataUse.set({ month: month(), est: { wifi: 0, mobile: 0 }, warned: 0 });
  NativeAudio?.resetUsage?.().catch(() => {});
  return refreshMeasured();
}

/* ---------- Monthly mobile-data budget ---------- */

export const mobileUsed = () => (measured.get().month === month() ? measured.get().mobile : 0) + (dataUse.get().month === month() ? dataUse.get().est.mobile : 0);
export const budgetBytes = () => (Number(settings.get().dataBudgetMB) || 0) * MB;
export const budgetLeft = () => (budgetBytes() ? Math.max(0, budgetBytes() - mobileUsed()) : null);
export const overBudget = () => Boolean(budgetBytes()) && mobileUsed() >= budgetBytes();

let toastFn = null;
export const setNotifier = (fn) => (toastFn = fn);
function checkBudget() {
  const b = budgetBytes();
  if (!b) return;
  const used = mobileUsed() / b;
  const d = dataUse.get();
  if (used >= 1 && d.warned < 2) {
    dataUse.set({ warned: 2 });
    toastFn?.('Your monthly mobile-data budget for Neevora is used up. Streaming waits for Wi-Fi.');
  } else if (used >= 0.8 && d.warned < 1) {
    dataUse.set({ warned: 1 });
    toastFn?.('80% of your monthly mobile-data budget for Neevora is used.');
  }
}

/* ---------- May this song stream right now? ---------- */

// -> null (go ahead) or the reason it can't, in plain words.
export function streamBlock() {
  if (!onMobileData()) return null;
  const s = settings.get();
  if (s.wifiOnly) return 'Wi-Fi only is on: this song needs the internet. Connect to Wi-Fi, or turn it off in Data Saver.';
  if (overBudget()) return "This month's mobile-data budget for Neevora is used up. Connect to Wi-Fi, or raise the budget in Data Saver.";
  return null;
}

// Mobile data warning: once per session, the first time a song streams on mobile data.
let warnedMobile = false;
export function maybeWarnMobile() {
  if (warnedMobile || !onMobileData() || settings.get().mobileWarn === false) return;
  warnedMobile = true;
  toastFn?.('Streaming on mobile data. Data Saver can limit this.');
}

export const fmtBytes = (b) => (b >= 1024 * MB ? (b / 1024 / MB).toFixed(2) + ' GB' : b >= MB ? (b / MB).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');

/* ---------- Network Rescue: bounded retries ---------- */

// Delays between tries (seconds): grows, and stops after the last one.
export const RETRY_DELAYS = [2, 4, 8, 16, 30];
