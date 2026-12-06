// Neevora's free cloud helper (a Cloudflare Worker; see worker/).
// The phone uses it for only two things it can't do by itself:
//   1. finding full songs and playlists on YouTube (the YouTube key stays in the cloud);
//   2. the owner's viewer and feedback sheets (profiles, plays and feedback).
// Profile updates, plays and feedback wait in an outbox when the phone is
// offline and are sent when it's back online.
import { phoneFetch } from './http.js';

// The website served by the cloud helper uses the address it was opened from.
export const CLOUD = __NEEVORA_HOSTED__ && typeof location !== 'undefined' ? location.origin : String(__NEEVORA_CLOUD__ || '').replace(/\/+$/, '');
export const hasCloud = () => Boolean(CLOUD);

const OUTBOX = 'neevora.outbox';
const readBox = () => {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX) || '[]');
  } catch {
    return [];
  }
};
const writeBox = (items) => {
  try {
    localStorage.setItem(OUTBOX, JSON.stringify(items.slice(-500)));
  } catch {
    /* storage full: the sheets miss a few rows, the app keeps working */
  }
};

async function call(method, path, body, viewer, retried = false) {
  const res = await phoneFetch(CLOUD + path, {
    method,
    headers: { Accept: 'application/json', ...(viewer ? { 'X-Viewer': viewer } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  // 503 without Neevora's own answer: Cloudflare stopped the cloud for a
  // moment (busy, or too much work). Reading again usually works.
  if (res.status === 503 && !data?.error && method === 'GET' && !retried) {
    await new Promise((ok) => setTimeout(ok, 900));
    return call(method, path, body, viewer, true);
  }
  if (!res.ok) {
    const busy = res.status >= 500 ? "Neevora's cloud is busy right now. Please try again in a moment." : `Cloud error (${res.status})`;
    throw Object.assign(new Error(data?.error || busy), { status: res.status });
  }
  return data || {};
}

export function cloudPost(path, body, viewer) {
  if (!CLOUD) return Promise.reject(Object.assign(new Error('This needs the Neevora cloud'), { status: 503 }));
  return call('POST', path, body, viewer);
}

export function cloudGet(path, viewer) {
  if (!CLOUD) return Promise.reject(Object.assign(new Error('Full songs need the Neevora cloud'), { status: 503 }));
  return call('GET', path, null, viewer);
}

// Send now if possible, otherwise keep it for later. Order is kept.
// auth: send the signed-in account's proof too (fetched when it's sent, so
// it's still fresh after a while offline).
export function queue(method, path, body, { auth = false } = {}) {
  if (!CLOUD) return;
  writeBox([...readBox(), { method, path, body, ...(auth ? { auth: true } : {}) }]);
  flush();
}

const signInProof = () => import('../lib/firebase.js').then((f) => f.idToken()).catch(() => null);

let flushing = null;
export function flush() {
  if (!CLOUD || flushing) return flushing;
  flushing = (async () => {
    let box = readBox();
    while (box.length) {
      const item = box[0];
      try {
        const idToken = item.auth ? await signInProof() : null;
        await call(item.method, item.path, idToken ? { ...item.body, idToken } : item.body);
      } catch (e) {
        // Offline or the cloud is busy: try again later. A refused item (bad
        // data, deleted profile) is dropped so it can't block the rest.
        if (!e.status || e.status >= 500 || e.status === 429) break;
      }
      box = readBox().slice(1);
      writeBox(box);
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => flush());
  setTimeout(() => flush(), 4000);
  setInterval(() => flush(), 5 * 60 * 1000);
}
