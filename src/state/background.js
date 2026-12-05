// What sits behind the glass: the song's artwork, a preset scene, or your own photo.
import { createStore, load, save } from '../lib/store.js';

export const SCENES = [
  // Default: the colours of the Neevora icon, kept dark.
  { id: 'neevora', name: 'Neevora', colors: ['#8a3ffc', '#d935c6', '#ff4fbf'], base: '#0d0115', dim: 0.42 },
  { id: 'aurora', name: 'Aurora', colors: ['#8b5cf6', '#22d3ee', '#34d399'], base: '#0a1020' },
  { id: 'sunset', name: 'Sunset', colors: ['#f97316', '#e11d48', '#a855f7'], base: '#1d0b14' },
  { id: 'ocean', name: 'Ocean', colors: ['#0ea5e9', '#2563eb', '#14b8a6'], base: '#06121f' },
  { id: 'forest', name: 'Forest', colors: ['#16a34a', '#0d9488', '#84cc16'], base: '#07130d' },
  { id: 'nebula', name: 'Nebula', colors: ['#4f46e5', '#c026d3', '#f43f5e'], base: '#0b0820' },
  { id: 'gold', name: 'Golden hour', colors: ['#f59e0b', '#fb7185', '#facc15'], base: '#1a1008' },
  { id: 'mint', name: 'Mint', colors: ['#2dd4bf', '#a78bfa', '#38bdf8'], base: '#0a1518' },
  { id: 'midnight', name: 'Midnight', colors: ['#1e3a8a', '#312e81', '#0f766e'], base: '#05060d' },
  { id: 'mono', name: 'Graphite', colors: ['#52525b', '#3f3f46', '#71717a'], base: '#0a0a0c' },
];

// Good starting blur/dim for each kind of background.
export const DEFAULTS = {
  artwork: { blur: 90, dim: 0.25 },
  scene: { blur: 90, dim: 0.1 },
  photo: { blur: 6, dim: 0.35 },
};

const KEY = 'neevora.background';
const VERSION = 2; // bump when the default background changes
const FRESH = { v: VERSION, mode: 'scene', scene: 'neevora', blur: DEFAULTS.scene.blur, dim: 0.42, motion: true };
// Saves from before the Neevora theme move to the new default once.
// (Checked on the raw save, because load() fills in missing fields.)
let savedVersion = null;
try {
  savedVersion = JSON.parse(localStorage.getItem(KEY) || 'null')?.v ?? null;
} catch {
  savedVersion = null;
}
export const background = createStore(savedVersion === VERSION ? load(KEY, FRESH) : FRESH);
save(KEY, background.get());
background.subscribe(() => save(KEY, background.get()));

// The photo itself is kept separately: it's large and rarely changes.
const PHOTO_KEY = 'neevora.background.photo';
export const photo = createStore({ src: safeGet(PHOTO_KEY) });

function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setMode(mode, patch = {}) {
  background.set({ mode, ...DEFAULTS[mode], ...patch });
}

export const setScene = (id) =>
  setMode('scene', { scene: id, dim: SCENES.find((s) => s.id === id)?.dim ?? DEFAULTS.scene.dim });

// Shrink the picture so it fits in browser storage and stays fast.
export async function setPhotoFromFile(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Please choose an image file');
  const url = URL.createObjectURL(file);
  try {
    return await savePhoto(await loadImage(url));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function setPhotoFromUrl(link) {
  if (!/^https?:\/\//i.test(link.trim())) throw new Error('Paste a link that starts with http:// or https://');
  const src = link.trim();
  try {
    // Best case: copy the picture so it works offline and loads instantly.
    return await savePhoto(await loadImage(src, true));
  } catch {
    // The site doesn't allow copying: if it still displays, keep the link itself.
    try {
      await loadImage(src);
    } catch {
      throw new Error("Couldn't load that image. Check the link, or download the picture and upload it.");
    }
    store(src);
  }
}

function loadImage(src, crossOrigin = false) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function savePhoto(img) {
  const max = 1920;
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  let data = canvas.toDataURL('image/jpeg', 0.84);
  if (data.length > 2_400_000) data = canvas.toDataURL('image/jpeg', 0.6);
  store(data);
}

function store(src) {
  try {
    localStorage.setItem(PHOTO_KEY, src);
  } catch {
    throw new Error('That image is too large to save. Try a smaller one.');
  }
  photo.set({ src });
  setMode('photo');
}

export function removePhoto() {
  try {
    localStorage.removeItem(PHOTO_KEY);
  } catch {
    /* ignore */
  }
  photo.set({ src: null });
  if (background.get().mode === 'photo') setMode('artwork');
}
