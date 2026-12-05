// Songs Android's player can play on its own, without this page: for Android
// Auto (what the car shows when you browse) and for the wake-up alarm.
// Only addresses the artist allows apps to stream, songs on this phone, and
// Downloads. YouTube songs can't: they only play in YouTube's own player.
// The podcasts the listener follows go along too (the car's Podcasts tab);
// Android reads each show's own RSS feed for its episodes.
// What the car shows on top of this (Audius, top podcasts, the phone's songs,
// search) is worked out on Android: CarLibrary.java.
import { api } from './api.js';
import { CLOUD, songAudioUrl } from './community.js';
import { NativeAudio } from './nativeAudio.js';
import { downloads } from '../state/downloads.js';
import { history } from '../state/history.js';
import { library } from '../state/library.js';
import { podcasts } from '../state/podcasts.js';

const audius = (id) => `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=NEEVORA`;

export function nativeUrl(t) {
  if (!t?.id || t.vault) return null;
  const d = downloads.get().items[t.id];
  if (d?.path) return d.path;
  if (/^https:\/\//.test(t.src || '') && !/^https:\/\/localhost/.test(t.src)) return t.src;
  if (t.id.startsWith('aud:')) return audius(t.id.slice(4));
  if (t.id.startsWith('com:')) return songAudioUrl(t.id.slice(4));
  if (t.id.startsWith('loc:')) return 'content://media/external/audio/media/' + t.id.slice(4);
  // Neevora Originals: the copy built into the app (plays offline).
  if (t.id.startsWith('own:') && /^\/media\/[\w/.-]+$/.test(t.src || '')) return 'asset:///public' + t.src;
  if (t.id.startsWith('own:') && /^\/[\w/.-]+$/.test(t.src || '')) return CLOUD + t.src;
  return null;
}

export function nativeItem(t) {
  const url = nativeUrl(t);
  if (!url) return null;
  return {
    id: t.id,
    url,
    title: t.title || '',
    artist: t.artist || '',
    album: t.album || 'Neevora',
    artwork: /^https:\/\//.test(t.artwork || '') && !/^https:\/\/localhost/.test(t.artwork) ? t.artwork : '',
  };
}

const items = (tracks, max = 100) => {
  const out = [];
  for (const t of tracks) {
    const it = nativeItem(t);
    if (it) out.push(it);
    if (out.length >= max) break;
  }
  return out;
};

// Neevora Originals (built into the app, so they play offline too).
let originals = [];

// The lists the car shows.
export function nativeSections() {
  const recent = Object.values(history.get().songs)
    .sort((a, b) => b.last - a.last)
    .map((e) => e.t);
  const lib = library.get();
  const sections = [
    { id: 'recent', title: 'Recently played', items: items(recent, 60) },
    { id: 'downloads', title: 'Downloads', items: items(Object.values(downloads.get().items).map((d) => d.track)) },
    { id: 'liked', title: 'Liked Songs', items: items(lib.liked) },
    { id: 'originals', title: 'Neevora Originals', items: items(originals) },
    ...lib.playlists.slice(0, 12).map((p) => ({ id: 'pl:' + p.id, title: p.name, items: items(p.tracks) })),
  ];
  return sections.filter((s) => s.items.length);
}

// Followed podcasts with a feed Android can read: { id, title, author, artwork, feed }.
export function nativePodcasts() {
  return podcasts
    .get()
    .follows.filter((p) => p?.feed && /^https?:\/\//.test(p.feed))
    .slice(0, 100)
    .map((p) => ({ id: String(p.id), title: p.title || 'Podcast', author: p.author || '', artwork: /^https:\/\//.test(p.artwork || '') ? p.artwork : '', feed: p.feed }));
}

// Keep Android's copy up to date (a few seconds after anything changes).
let timer = null;
let last = '';
function push() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const sections = nativeSections();
    const pods = nativePodcasts();
    const key = JSON.stringify([sections, pods]);
    if (key === last) return;
    last = key;
    NativeAudio?.setLibrary?.({ sections, podcasts: pods }).catch(() => {});
  }, 3000);
}
export function startNativeLibrarySync() {
  if (!NativeAudio?.setLibrary) return;
  history.subscribe(push);
  library.subscribe(push);
  downloads.subscribe(push);
  podcasts.subscribe(push);
  push();
  api
    .originals()
    .then((r) => {
      originals = Array.isArray(r?.tracks) ? r.tracks : [];
      push();
    })
    .catch(() => {});
}
