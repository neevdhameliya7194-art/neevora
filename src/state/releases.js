// New release alerts: new albums and singles from the artists the listener
// plays most (and the artists of their liked songs). Checked at most every
// 12 hours while Neevora is open, with one catalog lookup per 10 artists.
// New ones show on Home ("New releases for you") and, if allowed, as a
// notification (Android) or a browser notification (website).
// Settings → Notifications → New release alerts switches this off.
import { api } from '../lib/api.js';
import { createStore, load, save } from '../lib/store.js';
import { NativeAudio } from '../lib/nativeAudio.js';
import { allSongs, DAY } from './history.js';
import { library } from './library.js';
import { settings } from './settings.js';
import { isHidden, mainArtist } from './signals.js';
import { hasProfile } from './profile.js';

const KEY = 'neevora.releases';
const EVERY = 12 * 60 * 60 * 1000;
const NEW_FOR = 14 * DAY; // a release counts as new for two weeks
const KEEP_FOR = 30 * DAY;
const WATCH = 15; // how many artists

// items: [{ id, title, artist, artistId, artwork, year, released, watched, watchedName, found }]
// seen: album id -> true (opened, so no dot);  told: album id -> true (in a notification)
export const releases = createStore(load(KEY, { checked: 0, items: [], seen: {}, told: {}, artists: [] }));
releases.subscribe(() => save(KEY, releases.get()));

export const alertsOn = () => settings.get().releaseAlerts !== false;

// The artists to watch: most played in the last 90 days, then liked songs' artists.
export function watchedArtists(now = Date.now()) {
  const score = new Map();
  const add = (t, w) => {
    const id = String(t.artistId || '');
    if (!/^\d+$/.test(id) || isHidden(t)) return;
    const a = score.get(id) || { id, name: mainArtist(t.artist), w: 0 };
    a.w += w;
    score.set(id, a);
  };
  for (const e of allSongs()) {
    const recent = e.times.filter((x) => now - x < 90 * DAY).length;
    if (recent) add(e.t, recent);
  }
  for (const t of library.get().liked.slice(0, 200)) add(t, 2);
  return [...score.values()].sort((a, b) => b.w - a.w).slice(0, WATCH);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const releasedAt = (r) => Date.parse(r.released || '') || 0;

// Tells the listener (returns whether a notification was really shown or posted).
function notify(fresh) {
  if (!fresh.length || !alertsOn()) return false;
  const names = [...new Set(fresh.map((r) => r.watchedName || mainArtist(r.artist)))];
  const one = fresh.length === 1 ? fresh[0] : null;
  const title = one ? `New from ${one.watchedName || mainArtist(one.artist)}` : `${fresh.length} new releases for you`;
  const text = one ? `${one.title.replace(/ - Single$/, '')} is out now. Tap to listen.` : `New music from ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}.`;
  const url = one ? '#/album/' + one.id : '#/';
  if (NativeAudio?.scheduleReminder) {
    NativeAudio.scheduleReminder({ id: 'release-' + fresh.map((r) => r.id).join('-').slice(0, 60), at: Date.now(), title, text, kind: 'releases', url }).catch(() => {});
    return true;
  }
  // Website: only if notifications were already allowed (Settings → Notifications).
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
    const n = new Notification(title, { body: text, icon: one?.artwork || '/icon-192.png', badge: '/favicon.png', tag: 'neevora-releases' });
    n.onclick = () => {
      window.focus();
      location.hash = url;
      n.close();
    };
    return true;
  } catch {
    /* some browsers only allow notifications from a service worker */
    return false;
  }
}

// Explicit and clean versions (and reissues) of one release are one release.
const baseTitle = (t) =>
  String(t || '')
    .toLowerCase()
    .replace(/ - (single|ep)$/, '')
    .replace(/\s*[([](explicit|clean|deluxe[^)\]]*|remastered[^)\]]*)[)\]]/g, '')
    .trim();
const releaseKey = (r) => baseTitle(r.title) + '|' + (r.watched || mainArtist(r.artist).toLowerCase());
const better = (a, b) => {
  const clean = settings.get().noExplicit;
  const ea = a.explicit === true || /explicit/i.test(a.title);
  const eb = b.explicit === true || /explicit/i.test(b.title);
  if (ea !== eb) return clean ? (ea ? b : a) : ea ? a : b;
  return a;
};

let busy = false;

// Looks for new releases if it's been 12 hours (or `force`).
export async function checkReleases({ force = false } = {}) {
  if (busy || !alertsOn() || !hasProfile()) return;
  const now = Date.now();
  const st = releases.get();
  if (!force && now - st.checked < EVERY) return;
  const artists = watchedArtists(now);
  if (!artists.length) return;
  busy = true;
  try {
    const found = [];
    let ok = false;
    for (let i = 0; i < artists.length; i += 10) {
      const chunk = artists.slice(i, i + 10);
      try {
        const r = await api.latest(chunk.map((a) => a.id));
        ok = true;
        for (const al of r.albums || []) {
          const at = releasedAt(al);
          if (!at || at > now || now - at > NEW_FOR) continue; // not out yet (found next time), or not new
          const who = chunk.find((a) => a.id === al.watched);
          found.push({ ...al, watchedName: who?.name || mainArtist(al.artist), found: now });
        }
      } catch {
        /* offline or the catalog is busy: try the rest, and again next time */
      }
      if (i + 10 < artists.length) await wait(4000);
    }
    if (!ok) return; // nothing could be checked: try again next time the app opens
    const old = releases.get();
    const byKey = new Map();
    for (const al of [...old.items.filter((x) => now - releasedAt(x) < KEEP_FOR), ...found]) {
      const k = releaseKey(al);
      const had = byKey.get(k);
      // Keep the one already shown (its seen/told marks), unless the other version suits better.
      byKey.set(k, had ? (old.items.includes(had) ? had : better(had, al)) : al);
    }
    const items = [...byKey.values()].sort((a, b) => releasedAt(b) - releasedAt(a)).slice(0, 30);
    // Tell the listener about the ones they haven't been told about (out in the last week).
    const fresh = items.filter((x) => !old.told[x.id] && !old.seen[x.id] && now - releasedAt(x) < 7 * DAY);
    const told = { ...old.told };
    // Marked as told only once a notification was really shown (switched off
    // meanwhile, or not allowed: the listener sees them on Home instead).
    if (notify(fresh)) for (const x of fresh) told[x.id] = true;
    releases.set({ checked: now, items, told, artists: artists.map((a) => a.name) });
  } finally {
    busy = false;
  }
}

export function markSeen(id) {
  if (releases.get().seen[id]) return;
  releases.set((s) => ({ seen: { ...s.seen, [id]: true } }));
}

// Checks when the app starts and whenever it comes back to the front.
let started = false;
export function startReleaseWatch() {
  if (started) return;
  started = true;
  setTimeout(() => checkReleases(), 8000); // after the first screen has loaded
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkReleases();
  });
}

export const newReleases = (s) => s.items.filter((x) => Date.now() - releasedAt(x) < NEW_FOR);
