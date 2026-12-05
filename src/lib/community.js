// Talks to Neevora's free cloud helper about community libraries: song
// libraries that listeners publish for everyone. The website and the Android
// app both call the cloud directly (it allows cross-site requests).
import { createStore } from './store.js';

const BUILT_IN = String(__NEEVORA_CLOUD__ || '').replace(/\/+$/, '');
// Testing on the PC: point at a local copy of the cloud helper (npm run dev only).
//   localStorage.setItem('neevora.cloud', 'http://127.0.0.1:8799')
function base() {
  if (__NEEVORA_HOSTED__) return location.origin; // the website on the cloud helper itself
  try {
    if (import.meta.env.DEV) return (localStorage.getItem('neevora.cloud') || BUILT_IN).replace(/\/+$/, '');
  } catch {
    /* storage blocked */
  }
  return BUILT_IN;
}
export const CLOUD = base();
export const hasCommunity = () => Boolean(CLOUD);

const OFFLINE = "Can't reach Neevora's community right now. Check your internet connection.";

// The listener's private ID proves which libraries are theirs.
function viewer() {
  try {
    return JSON.parse(localStorage.getItem('neevora.profile') || '{}').id || null;
  } catch {
    return null;
  }
}
const headers = (extra = {}) => ({ ...(viewer() ? { 'X-Viewer': viewer() } : {}), ...extra });

async function call(method, path, body) {
  if (!CLOUD) throw new Error('Community libraries need the Neevora cloud');
  let res;
  try {
    res = await fetch(CLOUD + '/community' + path, {
      method,
      headers: headers(body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw Object.assign(new Error(OFFLINE), { offline: true });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Something went wrong (${res.status})`), { status: res.status, data });
  return data;
}

// Sends a file with progress (fetch can't report upload progress).
function sendFile(method, path, blob, onProgress) {
  return new Promise((resolve, reject) => {
    if (!CLOUD) return reject(new Error('Community libraries need the Neevora cloud'));
    const xhr = new XMLHttpRequest();
    xhr.open(method, CLOUD + '/community' + path);
    for (const [k, v] of Object.entries(headers())) xhr.setRequestHeader(k, v);
    xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(Object.assign(new Error(data.error || `Upload failed (${xhr.status})`), { status: xhr.status, data }));
    };
    xhr.onerror = () => reject(Object.assign(new Error(OFFLINE), { offline: true }));
    xhr.ontimeout = xhr.onerror;
    xhr.send(blob);
  });
}

export const communityApi = {
  list: (q = '') => call('GET', '/libraries' + (q ? '?q=' + encodeURIComponent(q) : '')),
  mine: () => call('GET', '/mine'),
  get: (id) => call('GET', '/libraries/' + id),
  create: (details) => call('POST', '/libraries', details),
  update: (id, patch) => call('PATCH', '/libraries/' + id, patch),
  publish: (id) => call('POST', `/libraries/${id}/publish`),
  remove: (id) => call('DELETE', '/libraries/' + id),
  reorder: (id, ids) => call('PUT', `/libraries/${id}/order`, { ids }),
  setCover: (id, blob) => sendFile('PUT', `/libraries/${id}/cover`, blob),
  removeCover: (id) => call('DELETE', `/libraries/${id}/cover`),
  addSong: (id, { title, duration, blob }, onProgress) =>
    sendFile('POST', `/libraries/${id}/songs?title=${encodeURIComponent(title)}&duration=${Math.round(duration || 0)}`, blob, onProgress),
  renameSong: (songId, title) => call('PATCH', '/songs/' + songId, { title }),
  removeSong: (songId, last = false) => call('DELETE', '/songs/' + songId + (last ? '?last=1' : '')),
  report: (body) => call('POST', '/report', body),
  // Owner accounts only: a YouTube channel's uploads as a library (kept up to date by the cloud).
  addYouTube: (idToken, channel) => call('POST', '/youtube', { idToken, channel }),
};

export const coverUrl = (lib) => (lib?.cover ? CLOUD + lib.cover : null);

// A community song as a Neevora track (plays in Neevora's own player, so it
// keeps going in the background and with the screen locked).
export function communityTrack(lib, song) {
  // A song from one of the owner's YouTube channels: YouTube's own player.
  if (song.videoId) {
    return {
      id: 'yt:' + song.videoId,
      videoId: song.videoId,
      title: song.title,
      artist: lib.artist,
      artistId: null,
      album: lib.name,
      albumId: null,
      artwork: song.artwork || coverUrl(lib) || '/logo.png',
      duration: song.duration || 0,
      preview: null,
      explicit: false,
      community: lib.id,
    };
  }
  return {
    id: 'com:' + song.id,
    title: song.title,
    artist: lib.artist,
    artistId: null,
    album: lib.name,
    albumId: null,
    artwork: coverUrl(lib) || '/logo.png',
    duration: song.duration || 0,
    preview: null,
    src: CLOUD + song.audio,
    explicit: false,
    community: lib.id,
  };
}
export const songAudioUrl = (songId) => `${CLOUD}/community/songs/${songId}/audio`;

// Bumped whenever this listener changes something, so lists refresh.
export const communityChanged = createStore({ n: 0 });
export const bumpCommunity = () => communityChanged.set((s) => ({ n: s.n + 1 }));
