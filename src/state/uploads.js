// "Your songs": song files the listener adds from their phone or computer.
// They're kept on this device (IndexedDB) and play in Neevora's own player,
// so they keep going in the background and with the screen locked. From here
// they can be published to everyone as a community library.
import { createStore } from '../lib/store.js';

const DB = 'neevora-uploads';
const STORE = 'songs';
export const MAX_LOCAL_BYTES = 80 * 1024 * 1024; // one file kept on the device
export const AUDIO_EXT = /\.(mp3|m4a|aac|mp4|ogg|oga|opus|wav|flac|webm)$/i;

export const uploads = createStore({ ready: false, songs: [] }); // songs: details only, newest first

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Not enough space on this device'));
  });
}

const meta = ({ blob, ...rest }) => rest; // eslint-disable-line no-unused-vars

async function refresh() {
  try {
    const all = await tx('readonly', (s) => s.getAll());
    uploads.set({ ready: true, songs: (all || []).map(meta).sort((a, b) => b.added - a.added) });
  } catch {
    uploads.set({ ready: true, songs: [] });
  }
}
if (typeof indexedDB !== 'undefined') refresh();

// A song file as a Neevora track.
export function uploadTrack(s) {
  return {
    id: 'up:' + s.id,
    title: s.title,
    artist: s.artist,
    artistId: null,
    album: 'Your songs',
    albumId: null,
    artwork: '/logo.png',
    duration: s.duration || 0,
    preview: null,
    explicit: false,
    upload: true,
  };
}

// "my_song-final (1).mp3" -> "My song final"
export function titleFromFile(name) {
  const t = name
    .replace(/\.[^.]+$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s*\(\d+\)$/, '')
    .replace(/\s+-\s+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 100) || 'Untitled song';
}

// Song length in milliseconds (0 if the browser can't tell).
export function durationOf(blob) {
  return new Promise((resolve) => {
    const a = document.createElement('audio');
    const url = URL.createObjectURL(blob);
    const done = (ms) => {
      URL.revokeObjectURL(url);
      a.removeAttribute('src');
      resolve(ms);
    };
    const timer = setTimeout(() => done(0), 8000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      clearTimeout(timer);
      done(Number.isFinite(a.duration) ? Math.round(a.duration * 1000) : 0);
    };
    a.onerror = () => {
      clearTimeout(timer);
      done(-1); // not playable here
    };
    a.src = url;
  });
}

const isAudio = (f) => /^audio\//.test(f.type) || AUDIO_EXT.test(f.name || '');

// Adds picked files. Returns { added: [...], skipped: [{name, why}] }.
export async function addFiles(files, artist) {
  const added = [];
  const skipped = [];
  try {
    await navigator.storage?.persist?.(); // ask the browser not to clear them
  } catch {
    /* fine */
  }
  for (const f of files) {
    if (!isAudio(f)) {
      skipped.push({ name: f.name, why: "isn't a song file" });
      continue;
    }
    if (f.size > MAX_LOCAL_BYTES) {
      skipped.push({ name: f.name, why: 'is bigger than 80 MB' });
      continue;
    }
    const duration = await durationOf(f);
    if (duration < 0) {
      skipped.push({ name: f.name, why: "can't be played on this device" });
      continue;
    }
    const song = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      title: titleFromFile(f.name),
      artist: artist || 'Me',
      duration,
      size: f.size,
      type: f.type || 'audio/mpeg',
      file: f.name,
      added: Date.now(),
      published: [], // [{ lib, song }] where it's been published
    };
    try {
      await tx('readwrite', (s) => s.put({ ...song, blob: f }));
      added.push(song);
    } catch {
      skipped.push({ name: f.name, why: "couldn't be saved (is the device full?)" });
    }
  }
  await refresh();
  return { added, skipped };
}

export async function getBlob(id) {
  const row = await tx('readonly', (s) => s.get(id));
  return row?.blob || null;
}

async function patch(id, fn) {
  const row = await tx('readonly', (s) => s.get(id));
  if (!row) return;
  await tx('readwrite', (s) => s.put({ ...row, ...fn(row) }));
  await refresh();
}

export const renameUpload = (id, title) => patch(id, () => ({ title: String(title).trim().slice(0, 100) || 'Untitled song' }));
export const markPublished = (id, lib, song) => patch(id, (r) => ({ published: [...(r.published || []).filter((p) => p.lib !== lib), { lib, song }] }));

export async function removeUpload(id) {
  await tx('readwrite', (s) => s.delete(id));
  urls.delete(id);
  await refresh();
}

// Address the player can use for a song on this device (made once per song).
const urls = new Map();
export async function uploadSrc(id) {
  if (urls.has(id)) return urls.get(id);
  const blob = await getBlob(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  return url;
}

export const totalSize = () => uploads.get().songs.reduce((n, s) => n + (s.size || 0), 0);
