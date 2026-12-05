// Publishing "Your songs" as community libraries, and adding more later.
import { bumpCommunity, communityApi } from '../lib/community.js';
import { getBlob, markPublished, uploads } from './uploads.js';

export const PUBLISH_MAX = 20 * 1024 * 1024; // matches the cloud's limit per song
export const tooBig = (song) => (song.size || 0) > PUBLISH_MAX;

// A square cover, at most 600x600, as a JPEG (keeps uploads small and fast).
export async function squareCover(file) {
  if (!/^image\//.test(file.type)) throw new Error('Please pick a picture');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That picture couldn't be opened"));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const out = Math.min(600, side);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = out;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Uploads songs (from this device) into a library, one by one.
// onProgress({ index, id, progress, done, error }) for each song.
async function sendSongs(libId, ids, onProgress) {
  const songs = uploads.get().songs;
  const sent = [];
  const failed = [];
  for (let i = 0; i < ids.length; i++) {
    const s = songs.find((x) => x.id === ids[i]);
    if (!s) continue;
    const report = (p) => onProgress?.({ index: i, id: s.id, ...p });
    try {
      const blob = await getBlob(s.id);
      if (!blob) throw new Error('This song is no longer on this device');
      report({ progress: 0 });
      const { song } = await communityApi.addSong(libId, { title: s.title, duration: s.duration, blob }, (p) => report({ progress: p }));
      await markPublished(s.id, libId, song.id);
      sent.push(song);
      report({ progress: 1, done: true });
    } catch (e) {
      failed.push({ title: s.title, error: e.message });
      report({ error: e.message });
      if (e.offline || e.status === 413 || e.status === 507 || e.status === 429) {
        // No point trying the rest the same way.
        for (let j = i + 1; j < ids.length; j++) {
          const rest = songs.find((x) => x.id === ids[j]);
          if (rest) failed.push({ title: rest.title, error: e.message });
          onProgress?.({ index: j, id: ids[j], error: e.message });
        }
        break;
      }
    }
  }
  return { sent, failed };
}

// Makes the library, adds the cover and songs, then shows it to everyone.
export async function publishLibrary({ details, cover, songIds }, onProgress) {
  if (!songIds.length) throw new Error('Pick at least one song to publish');
  const { library } = await communityApi.create({ ...details, rights: true });
  if (cover) await communityApi.setCover(library.id, cover).catch(() => null); // the songs matter more
  const { sent, failed } = await sendSongs(library.id, songIds, onProgress);
  if (!sent.length) {
    await communityApi.remove(library.id).catch(() => null);
    throw new Error(failed[0]?.error || 'No songs could be uploaded');
  }
  const out = await communityApi.publish(library.id);
  bumpCommunity();
  return { library: out.library, failed };
}

export async function addSongs(libId, songIds, onProgress) {
  const result = await sendSongs(libId, songIds, onProgress);
  bumpCommunity();
  return result;
}
