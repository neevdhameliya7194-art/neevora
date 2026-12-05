// Downloads: songs kept on this device so they play without internet.
//
// Only songs whose owners allow it:
//  - songs on Audius whose artist switched downloads on for that song
//  - Neevora Originals (on the website; the Android app already carries them)
// Songs from YouTube and other catalogs can't be downloaded: they only stream.
//
// Android app: saved as files inside Neevora's own storage (DownloadsPlugin.java),
// played by Android's player. Website: kept in the browser's storage (Cache API).
// Removed when Neevora is uninstalled, or with "Remove" / "Remove all".
import { registerPlugin } from '@capacitor/core';
import { createStore, load, save } from '../lib/store.js';
import { IS_ANDROID, IS_NATIVE } from '../lib/server.js';
import { slim } from './history.js';

const KEY = 'neevora.downloads';
const CACHE = 'neevora-downloads-v1';
const Native = IS_ANDROID ? registerPlugin('NeevoraDownloads') : null;

// items: id -> { track, size, at, path? }   active: id -> { done, total }
export const downloads = createStore({ items: load(KEY, {}), active: {} });
downloads.subscribe(() => save(KEY, downloads.get().items));

const audiusStream = (id) => `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=NEEVORA`;

// Can this song be downloaded? (Its owner allows it.)
export function canDownload(t) {
  if (!t?.id || t.vault) return false;
  if (t.id.startsWith('aud:')) return Boolean(t.downloadable);
  if (t.id.startsWith('own:')) return !IS_NATIVE; // the app has them built in
  return false;
}
export const isDownloaded = (id) => Boolean(downloads.get().items[id]);

async function sourceFor(t) {
  if (t.id.startsWith('aud:')) return audiusStream(t.id.slice(4));
  if (t.id.startsWith('own:')) {
    if (t.src) return t.src;
    const { api } = await import('../lib/api.js');
    const mine = await api.originals();
    return mine?.tracks?.find((x) => x.id === t.id)?.src || null;
  }
  return null;
}

const fileKey = (id) => id.replace(/[^\w.-]/g, '_');
const cacheUrl = (id) => `/__downloads/${fileKey(id)}`;

let listening = false;
function listen() {
  if (listening || !Native) return;
  listening = true;
  Native.addListener('progress', (e) => {
    const active = { ...downloads.get().active };
    if (active[e.id]) active[e.id] = { done: e.done, total: e.total };
    downloads.set({ active });
  });
}

export async function downloadSong(track) {
  if (!canDownload(track)) throw new Error("This song's artist doesn't allow downloads");
  if (isDownloaded(track.id) || downloads.get().active[track.id]) return;
  const url = await sourceFor(track);
  if (!url) throw new Error("Couldn't find this song's file");
  downloads.set((s) => ({ active: { ...s.active, [track.id]: { done: 0, total: 0 } } }));
  try {
    let size = 0;
    let path = null;
    if (Native) {
      listen();
      const r = await Native.download({ id: fileKey(track.id), url });
      size = r.size;
      path = r.path;
    } else {
      const res = await fetch(url);
      if (!res.ok) throw new Error("Couldn't download this song");
      const blob = await res.blob();
      size = blob.size;
      const cache = await caches.open(CACHE);
      await cache.put(cacheUrl(track.id), new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg' } }));
    }
    downloads.set((s) => {
      const active = { ...s.active };
      delete active[track.id];
      return { active, items: { ...s.items, [track.id]: { track: slim(track), size, at: Date.now(), path } } };
    });
  } catch (e) {
    downloads.set((s) => {
      const active = { ...s.active };
      delete active[track.id];
      return { active };
    });
    throw new Error(e?.message || "Couldn't download this song");
  }
}

export async function removeDownload(id) {
  const item = downloads.get().items[id];
  if (!item) return;
  try {
    if (Native) await Native.remove({ id: fileKey(id) });
    else await (await caches.open(CACHE)).delete(cacheUrl(id));
  } catch {
    /* already gone */
  }
  downloads.set((s) => {
    const items = { ...s.items };
    delete items[id];
    return { items };
  });
}

export async function removeAllDownloads() {
  for (const id of Object.keys(downloads.get().items)) await removeDownload(id);
}

// Where to play a downloaded song from (null if it isn't downloaded).
const blobUrls = new Map();
export async function downloadedSrc(id) {
  const item = downloads.get().items[id];
  if (!item) return null;
  if (Native) return item.path || null;
  if (blobUrls.has(id)) return blobUrls.get(id);
  try {
    const res = await (await caches.open(CACHE)).match(cacheUrl(id));
    if (!res) return null;
    const url = URL.createObjectURL(await res.blob());
    blobUrls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

export const downloadedTracks = () =>
  Object.values(downloads.get().items)
    .sort((a, b) => b.at - a.at)
    .map((d) => d.track);
