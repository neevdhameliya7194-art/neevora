// Music Time Capsules: a playlist, a note and a date to open it on.
// Kept on this device (and synced with Neevora Anywhere when that's on). In the
// Android app a reminder notification is scheduled for the opening day; on the
// website the capsule simply shows as ready when the day comes.
// Songs are saved as song details, not audio: when a capsule is opened they
// play from wherever they're available then (a song can disappear from a
// service over the years, and Neevora can't promise it won't).
import { createStore, load, save } from '../lib/store.js';
import { NativeAudio } from '../lib/nativeAudio.js';
import { slim } from './history.js';

const KEY = 'neevora.capsules';
// items: [{ id, title, note, mood, created, opensAt, openedAt, updated, tracks: [...] }]
// gone: { id: deleted time } (so a deletion syncs to other devices)
export const capsules = createStore(load(KEY, { items: [], gone: {} }));
capsules.subscribe(() => save(KEY, capsules.get()));

export const MOODS = ['Happy', 'Nostalgic', 'Romantic', 'Calm', 'Hopeful', 'Celebration', 'Road trip', 'Study'];
export const isOpenable = (c, now = Date.now()) => Boolean(c.openedAt) || now >= c.opensAt;

function remind(c) {
  if (!NativeAudio?.scheduleReminder) return;
  if (c.openedAt || c.opensAt <= Date.now()) NativeAudio.cancelReminder?.({ id: c.id }).catch(() => {});
  else NativeAudio.scheduleReminder({ id: c.id, at: c.opensAt, title: `Your time capsule "${c.title}" is ready`, text: 'Open Neevora to listen to it.' }).catch(() => {});
}

export function validate({ title, opensAt, tracks }) {
  if (!String(title || '').trim()) return 'Please give your capsule a title.';
  if (!(opensAt > Date.now())) return 'Choose an opening date in the future.';
  if (!tracks?.length) return 'Add at least one song.';
  return null;
}

export function createCapsule({ title, note, mood, opensAt, tracks }) {
  const err = validate({ title, opensAt, tracks });
  if (err) throw new Error(err);
  const c = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: String(title).trim().slice(0, 80),
    note: String(note || '').slice(0, 2000),
    mood: MOODS.includes(mood) ? mood : '',
    created: Date.now(),
    opensAt,
    openedAt: null,
    updated: Date.now(),
    tracks: tracks.filter((t) => t?.id && !t.vault).slice(0, 200).map(slim),
  };
  capsules.set((s) => ({ items: [c, ...s.items] }));
  remind(c);
  return c;
}

export function updateCapsule(id, patch) {
  let changed = null;
  capsules.set((s) => ({
    items: s.items.map((c) => {
      if (c.id !== id) return c;
      changed = { ...c, ...patch, title: String(patch.title ?? c.title).trim().slice(0, 80) || c.title, note: String(patch.note ?? c.note).slice(0, 2000), updated: Date.now() };
      return changed;
    }),
  }));
  if (changed) remind(changed);
  return changed;
}

export const openCapsule = (id) => updateCapsule(id, { openedAt: Date.now() });

export function deleteCapsule(id) {
  capsules.set((s) => ({ items: s.items.filter((c) => c.id !== id), gone: { ...s.gone, [id]: Date.now() } }));
  NativeAudio?.cancelReminder?.({ id }).catch(() => {});
}

// Reminders for capsules that came from another device.
export const scheduleAll = () => capsules.get().items.forEach(remind);

// A file with the capsule (details, note and song list) to keep or share.
export function exportCapsule(c) {
  const data = { app: 'neevora', kind: 'time-capsule', version: 1, exported: new Date().toISOString(), capsule: c };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `neevora-capsule-${c.title.replace(/[^\w-]+/g, '-').slice(0, 40) || 'capsule'}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
