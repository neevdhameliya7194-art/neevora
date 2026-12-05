// In-app updates for the Android app.
// The owner publishes a new version with `npm run release`; it goes to the
// free cloud helper as /app/Neevora.apk with /app/version.json. Neevora checks
// that file when it opens (and every few hours), shows "Update available", and
// downloads + installs the new APK inside the app.
import { registerPlugin } from '@capacitor/core';
import { createStore, load, save } from '../lib/store.js';
import { IS_ANDROID, IS_HOSTED, IS_NATIVE } from '../lib/server.js';
import { CLOUD } from '../app/cloud.js';
import { phoneFetch } from '../app/http.js';

export const CURRENT = __NEEVORA_VERSION__;
const codeOf = (v) => {
  const [a = 0, b = 0, c = 0] = String(v).split('.').map(Number);
  return a * 10000 + b * 100 + c;
};
export const label = (v) => 'v' + String(v).replace(/(\.0)+$/, '');
// The Android app updates itself from Neevora's cloud (an iPad app can't install updates itself).
export const canUpdateInApp = IS_ANDROID && Boolean(CLOUD);
// For the website's "Get the Android app" link.
export const apkUrl = CLOUD ? CLOUD + '/app/Neevora.apk' : null;

export const Updater = IS_ANDROID ? registerPlugin('NeevoraUpdater') : null;

const SKIP = 'neevora.update-skip';
export const updates = createStore({
  status: 'idle', // idle | checking | latest | available | error
  latest: null, // { version, code, label, notes, size, url }
  checkedAt: null,
  download: null, // { state: downloading|downloaded|needs-permission|installing|failed, percent, error }
  skipped: load(SKIP, null), // a version the listener said "Later" to (hides the banner only)
});

/* ---------- Changelog: what each release added ----------
   Kept by `npm run release` in the cloud (/app/changelog.json), newest first:
   [{ version, label, notes, date }] */
let changelogJob = null;
export function loadChangelog(force = false) {
  if (!CLOUD) return Promise.resolve([]);
  if (changelogJob && !force) return changelogJob;
  const url = `${CLOUD}/app/changelog.json?t=${Date.now()}`;
  const get = IS_NATIVE ? phoneFetch(url) : fetch(url);
  changelogJob = get
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => (Array.isArray(list) ? list : []))
    .catch(() => {
      changelogJob = null;
      return [];
    });
  return changelogJob;
}
export const latestNotes = () => loadChangelog(true).then((list) => list[0] || null);

/* ---------- "What's new" after updating the app ---------- */
const LAST = 'neevora.last-version';
export const whatsNew = createStore({ entries: null });
if (IS_NATIVE || IS_HOSTED) {
  let last = null;
  try {
    last = localStorage.getItem(LAST);
    localStorage.setItem(LAST, CURRENT);
  } catch {
    last = null;
  }
  // Updated (not a fresh install): show what this version (and any skipped ones) added.
  if (last && codeOf(last) < codeOf(CURRENT)) {
    loadChangelog().then((list) => {
      const fresh = list.filter((e) => codeOf(e.version) > codeOf(last) && codeOf(e.version) <= codeOf(CURRENT));
      if (fresh.length) whatsNew.set({ entries: fresh });
    });
  }
}
export const closeWhatsNew = () => whatsNew.set({ entries: null });

/* ---------- Notifications ---------- */
// Laptops/website: a browser notification when Neevora has been updated
// (while a Neevora tab is open, even in the background), if the listener allowed it.
export const webNotifySupported = typeof window !== 'undefined' && 'Notification' in window && !IS_NATIVE;
export async function allowWebNotifications() {
  if (!webNotifySupported) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}
export function notifyWebUpdate(entry) {
  if (!webNotifySupported || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(entry?.label ? `Neevora ${entry.label} is here` : 'Neevora has been updated', {
      body: (entry?.notes || 'New features and fixes are ready.') + ' Refresh Neevora to get them.',
      icon: '/icon-192.png',
      badge: '/favicon.png',
      tag: 'neevora-update',
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* some browsers only allow notifications from a service worker */
  }
}

// Android: ask once for permission to show update notifications (Android 13+).
// Neevora also checks for updates in the background every few hours and posts
// a notification with what's new, even when the app is closed (UpdateCheckWorker).
export async function askForAppNotifications() {
  if (!Updater) return;
  const KEY = 'neevora.asked-notify';
  try {
    if (localStorage.getItem(KEY)) return;
    localStorage.setItem(KEY, '1');
  } catch {
    return;
  }
  Updater.requestNotifications().catch(() => {});
}

export async function checkForUpdates() {
  if (!canUpdateInApp) return;
  if (updates.get().status === 'checking') return;
  updates.set({ status: 'checking' });
  try {
    const res = await phoneFetch(`${CLOUD}/app/version.json?t=${Date.now()}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('Could not check for updates');
    const latest = await res.json();
    const newer = codeOf(latest.version) > codeOf(CURRENT);
    updates.set({ status: newer ? 'available' : 'latest', latest, checkedAt: Date.now() });
  } catch {
    updates.set({ status: 'error', checkedAt: Date.now() });
  }
}

export function skipUpdate() {
  const v = updates.get().latest?.version || null;
  save(SKIP, v);
  updates.set({ skipped: v });
}

export async function startUpdate() {
  const { latest } = updates.get();
  if (!Updater || !latest) return;
  updates.set({ download: { state: 'downloading', percent: 0 } });
  try {
    await Updater.download({ url: CLOUD + latest.url, version: latest.version });
  } catch (e) {
    updates.set({ download: { state: 'failed', percent: 0, error: e?.message || 'The download failed' } });
  }
}

// Android needs the listener's OK (once) before Neevora can install updates.
export const allowInstalls = () => Updater?.openInstallSettings();

if (Updater) {
  Updater.addListener('progress', (d) => updates.set({ download: d })).catch(() => {});
  // Back from Android's "Install unknown apps" screen: carry on with the install.
  import('@capacitor/app').then(({ App }) =>
    App.addListener('resume', async () => {
      const { download, latest } = updates.get();
      if (download?.state !== 'needs-permission' || !latest) return;
      const { allowed } = await Updater.canInstall();
      if (allowed) Updater.installDownloaded({ version: latest.version }).catch(() => {});
    }),
  );
}

if (canUpdateInApp) {
  setTimeout(checkForUpdates, 5000);
  setInterval(checkForUpdates, 6 * 60 * 60 * 1000);
}
