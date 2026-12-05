// Private Listening Vault: private playlists, encrypted on this device.
//
// How it's protected (envelope encryption):
//   - The vault's contents are encrypted with a random 256-bit key (AES-GCM).
//   - Android app: that key is itself encrypted by a key inside Android's
//     Keystore that only works right after the listener unlocks with their
//     fingerprint / face / screen lock (android/.../VaultPlugin.java).
//   - Website: it's encrypted with a key made from a passphrase the listener
//     picks (PBKDF2, 310,000 rounds). The passphrase is never stored.
// Only encrypted bytes are ever saved. While unlocked, the contents live in
// memory only; Neevora locks the vault again when it goes to the background or
// after 5 idle minutes. Songs played from the vault are private: no history,
// no Recently played, no recommendations, nothing sent to the cloud, and the
// lock screen shows "Private listening". The vault is never synced.
import { createStore } from '../lib/store.js';
import { Vault } from '../lib/nativeAudio.js';
import { slim } from './history.js';

const KEY = 'neevora.vault';
const AUTO_LOCK = 5 * 60 * 1000;
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const readStored = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
};
const writeStored = (v) => {
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify(v));
    else localStorage.removeItem(KEY);
  } catch {
    throw new Error("Couldn't save the vault: this device's storage is full.");
  }
};

// Android uses its Keystore; elsewhere a passphrase.
export const METHOD = Vault ? 'device' : 'passphrase';

// open: unlocked (contents in memory); playlists: [{ id, name, tracks, created }]
export const vault = createStore({ exists: Boolean(readStored()), open: false, playlists: [], method: readStored()?.method || METHOD });

let dataKey = null; // CryptoKey, in memory only while unlocked
let idle = null;

async function aes(key, data, iv) {
  return crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
}
async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await aes(key, enc.encode(JSON.stringify(obj)), iv);
  return b64(iv) + '.' + b64(ct);
}
async function unseal(key, text) {
  const [iv, ct] = text.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
  return JSON.parse(dec.decode(plain));
}
const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function passKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const friendly = (e) => {
  const code = e?.code || e?.data?.code || '';
  if (code === 'cancelled') return Object.assign(new Error('Unlock cancelled'), { cancelled: true });
  if (code === 'no_lock') return new Error('Set a screen lock (PIN, pattern, fingerprint or face) in Android settings to use the Private Vault.');
  if (code === 'invalidated') return new Error("This phone's screen lock changed, so the old vault can't be opened any more. Delete the vault to start a new one.");
  return new Error(e?.message || "Couldn't unlock the vault");
};

function touchIdle() {
  clearTimeout(idle);
  if (vault.get().open) idle = setTimeout(lock, AUTO_LOCK);
}

/* ---------- Creating, unlocking, locking ---------- */

// Android: the phone's own unlock. Website: a passphrase (8+ characters).
export async function createVault(passphrase) {
  if (readStored()) throw new Error('You already have a vault');
  const raw = crypto.getRandomValues(new Uint8Array(32));
  let stored;
  if (Vault) {
    const st = await Vault.status();
    if (!st.secure) throw friendly({ code: 'no_lock' });
    try {
      await Vault.unlock({ title: 'Set up your Private Vault', subtitle: 'Confirm it is you' });
      const { data } = await Vault.encrypt({ text: b64(raw) });
      stored = { v: 1, method: 'device', wrapped: data };
    } catch (e) {
      throw friendly(e);
    }
  } else {
    if (String(passphrase || '').length < 8) throw new Error('Use a passphrase of at least 8 characters.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const kek = await passKey(passphrase, salt);
    stored = { v: 1, method: 'passphrase', salt: b64(salt), wrapped: await seal(kek, { k: b64(raw) }) };
  }
  dataKey = await importKey(raw);
  raw.fill(0);
  stored.data = await seal(dataKey, { playlists: [] });
  writeStored(stored);
  vault.set({ exists: true, open: true, playlists: [], method: stored.method });
  touchIdle();
}

export async function unlock(passphrase) {
  const stored = readStored();
  if (!stored) throw new Error('No vault yet');
  let raw;
  if (stored.method === 'device') {
    if (!Vault) throw new Error('This vault was made in the Neevora Android app and only opens there.');
    try {
      await Vault.unlock({ title: 'Unlock your Private Vault' });
      raw = unb64((await Vault.decrypt({ data: stored.wrapped })).text);
    } catch (e) {
      throw friendly(e);
    }
  } else {
    try {
      const kek = await passKey(String(passphrase || ''), unb64(stored.salt));
      raw = unb64((await unseal(kek, stored.wrapped)).k);
    } catch {
      throw new Error("That passphrase isn't right.");
    }
  }
  dataKey = await importKey(raw);
  raw.fill(0);
  const contents = await unseal(dataKey, stored.data);
  vault.set({ exists: true, open: true, playlists: contents.playlists || [] });
  touchIdle();
}

export function lock() {
  dataKey = null;
  clearTimeout(idle);
  vault.set({ open: false, playlists: [] });
}

// Away from Neevora: lock.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && vault.get().open) lock();
});

async function persist(playlists) {
  if (!dataKey) throw new Error('The vault is locked');
  const stored = readStored();
  stored.data = await seal(dataKey, { playlists });
  writeStored(stored);
  vault.set({ playlists });
  touchIdle();
}

/* ---------- Private playlists ---------- */

export const createPrivatePlaylist = (name) => {
  const p = { id: Date.now().toString(36), name: String(name || 'Private playlist').trim().slice(0, 80) || 'Private playlist', tracks: [], created: Date.now() };
  return persist([...vault.get().playlists, p]).then(() => p.id);
};
export const renamePrivatePlaylist = (id, name) => persist(vault.get().playlists.map((p) => (p.id === id ? { ...p, name: String(name).trim().slice(0, 80) || p.name } : p)));
export const deletePrivatePlaylist = (id) => persist(vault.get().playlists.filter((p) => p.id !== id));
export function addToPrivate(id, track) {
  const p = vault.get().playlists.find((x) => x.id === id);
  if (!p) throw new Error('That private playlist is gone');
  if (p.tracks.some((t) => t.id === track.id)) return Promise.resolve(false);
  const t = slim(track);
  return persist(vault.get().playlists.map((x) => (x.id === id ? { ...x, tracks: [...x.tracks, t] } : x))).then(() => true);
}
export const removeFromPrivate = (id, index) => persist(vault.get().playlists.map((x) => (x.id === id ? { ...x, tracks: x.tracks.filter((_, i) => i !== index) } : x)));

// Songs from the vault carry vault: true, which keeps their playing private.
export const privateTracks = (p) => p.tracks.map((t) => ({ ...t, vault: true }));

/* ---------- Export and delete ---------- */

export function exportVault() {
  if (!vault.get().open) throw new Error('Unlock the vault first');
  const data = { app: 'neevora', kind: 'private-vault', version: 1, exported: new Date().toISOString(), playlists: vault.get().playlists };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `neevora-private-vault-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function deleteVault() {
  lock();
  writeStored(null);
  await Vault?.reset?.().catch(() => {});
  vault.set({ exists: false, method: METHOD });
}

// While the vault screen is open in the Android app: no screenshots, and a blank
// thumbnail in recent apps.
export const protectScreen = (on) => Vault?.secure?.({ on }).catch(() => {});
