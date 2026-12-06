// Reminders that bring listeners back: their Wrapped (once a week, when there's
// enough listening for one) and news about features added to Neevora.
//
// News lives in the cloud as /app/news.json, newest first, so new features can
// be announced without a new app version:
//   [{ id, title, text, href: '#/…', date: 'YYYY-MM-DD', minVersion: '1.3.8' }]
//
// Android: the app tells the phone (UpdaterPlugin.setWrappedReady) whether a
// Wrapped is ready, its minutes and top artist, the news already seen here and
// whether reminders are on. WrappedReminder.java and NewsReminder.java post the
// notifications from the background check, even when Neevora is closed.
// Website: a browser notification while a Neevora tab is open (if allowed).
import { createStore, load, save } from '../lib/store.js';
import { IS_HOSTED, IS_NATIVE } from '../lib/server.js';
import { CLOUD } from '../app/cloud.js';
import { phoneFetch } from '../app/http.js';
import { makeRecap, periods } from './recap.js';
import { CURRENT, Updater, webNotifySupported } from './updates.js';

const DAY = 24 * 60 * 60 * 1000;
export const WRAPPED_EVERY = 7 * DAY;
const NEWS_EVERY = 3 * DAY; // never more than one feature notification in 3 days
const NEWS_FRESH = 45 * DAY; // older news isn't announced any more
const MIN_PLAYS = 10;

const codeOf = (v) => {
  const [a = 0, b = 0, c = 0] = String(v || '0').split('.').map(Number);
  return a * 10000 + b * 100 + c;
};

/* ---------- Settings: reminders on or off ---------- */
const PREFS = 'neevora.reminders';
export const reminders = createStore(load(PREFS, { on: true }));
export function setReminders(on) {
  reminders.set({ on });
  save(PREFS, { on });
  syncPhone();
}

/* ---------- The year's Wrapped, if there's enough music in it ---------- */
export function wrappedNow(now = new Date()) {
  const p = periods(now).find((x) => x.id === 'wrapped' || x.alias === 'wrapped');
  if (!p) return null;
  const r = makeRecap(p);
  return r.plays >= MIN_PLAYS ? { p, r } : null;
}

/* ---------- News about new features ---------- */
const SEEN = 'neevora.news-seen';
const seenIds = () => {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
export const news = createStore({ items: [], seen: seenIds() });

let newsJob = null;
export function loadNews(force = false) {
  if (!CLOUD) return Promise.resolve([]);
  if (newsJob && !force) return newsJob;
  const url = `${CLOUD}/app/news.json?t=${Date.now()}`;
  newsJob = (IS_NATIVE ? phoneFetch(url) : fetch(url))
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => {
      const items = (Array.isArray(list) ? list : [])
        .filter((n) => n && typeof n.id === 'string' && typeof n.title === 'string' && /^#\/[A-Za-z0-9/_?=&.%-]{0,200}$/.test(n.href || ''))
        // Only features this version has (an update notification tells about newer ones).
        .filter((n) => codeOf(n.minVersion) <= codeOf(CURRENT));
      news.set({ items });
      return items;
    })
    .catch(() => {
      newsJob = null;
      return [];
    });
  return newsJob;
}

// The newest feature this listener hasn't seen yet (recent ones only).
export function freshNews(now = Date.now()) {
  const { items, seen } = news.get();
  return items.find((n) => !seen.includes(n.id) && now - (Date.parse(n.date) || 0) < NEWS_FRESH) || null;
}

export function markNewsSeen(id) {
  const seen = [...new Set([...news.get().seen, id])].slice(-40);
  news.set({ seen });
  try {
    localStorage.setItem(SEEN, JSON.stringify(seen));
  } catch {
    /* private mode */
  }
  syncPhone();
}

/* ---------- Android: what the background reminders need ---------- */
let lastSync = '';
export function syncPhone() {
  if (!Updater?.setWrappedReady) return;
  const w = wrappedNow();
  const info = {
    ready: Boolean(w),
    minutes: w ? w.r.minutes : 0,
    artist: w?.r.artists[0]?.artist || '',
    year: w ? String(w.p.year || w.p.title || new Date().getFullYear()) : '',
    remind: reminders.get().on,
    newsSeen: news.get().seen.join(','),
  };
  const key = JSON.stringify(info);
  if (key === lastSync) return;
  lastSync = key;
  Updater.setWrappedReady(info).catch(() => {});
}

/* ---------- Website: browser notifications ---------- */
const WEB = 'neevora.web-reminded';
const awake = (d = new Date()) => d.getHours() >= 9 && d.getHours() < 22; // no late-night buzz

function showWeb(title, body, tag, href, onShow) {
  try {
    const n = new Notification(title, { body, icon: '/icon-192.png', badge: '/favicon.png', tag });
    n.onclick = () => {
      window.focus();
      location.hash = href;
      n.close();
    };
    onShow?.();
    return true;
  } catch {
    return false; // some browsers only allow notifications from a service worker
  }
}

export function webReminders(now = new Date()) {
  if (!webNotifySupported || Notification.permission !== 'granted' || !reminders.get().on || !awake(now)) return;
  const last = load(WEB, { wrapped: 0, news: 0 });
  const t = now.getTime();
  // Wrapped: once a week.
  if (t - last.wrapped >= WRAPPED_EVERY) {
    const w = wrappedNow(now);
    if (w) {
      const top = w.r.artists[0]?.artist;
      const wrapSeason = now.getMonth() === 11 || now.getMonth() === 0;
      const title = wrapSeason ? `Your ${w.p.title} Wrapped is waiting 🎁` : `Your ${w.p.title} in music so far`;
      const body = `${w.r.minutes.toLocaleString('en-IN')} minutes${top ? `, and ${top} on top` : ''}. Tap to play your story.`;
      if (showWeb(title, body, 'neevora-wrapped', '#/recap?p=wrapped&play=1')) {
        save(WEB, { ...last, wrapped: t });
        return; // one notification at a time
      }
    }
  }
  // A new feature: at most one every few days.
  if (t - last.news >= NEWS_EVERY) {
    const n = freshNews(t);
    if (n && showWeb(n.title, n.text || 'New in Neevora', 'neevora-news-' + n.id, n.href)) {
      save(WEB, { ...last, news: t });
      markNewsSeen(n.id);
    }
  }
}

/* ---------- Start ---------- */
if (typeof window !== 'undefined' && (IS_NATIVE || IS_HOSTED) && CLOUD) {
  const tick = () => {
    syncPhone();
    webReminders();
  };
  // After the opening animation and the first song, then every hour.
  setTimeout(() => loadNews().finally(tick), 20000);
  setInterval(() => loadNews(true).finally(tick), 60 * 60 * 1000);
}
