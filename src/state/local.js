// "On this phone": the music files already stored on the listener's Android
// phone (MP3, FLAC, M4A, OGG, WAV ...), read from Android's media library.
// Nothing is copied or uploaded; the songs play where they are, in Android's
// own player, so they work offline and with the screen off.
// (The website and computers use "Your songs" in the Library instead.)
import { Capacitor } from '@capacitor/core';
import { createStore } from '../lib/store.js';
import { LocalMusic } from '../lib/nativeAudio.js';

export const HAS_PHONE_MUSIC = Boolean(LocalMusic);

// status: 'idle' | 'asking' | 'denied' | 'scanning' | 'ready' | 'error'
export const phoneMusic = createStore({ status: 'idle', songs: [], error: null, scanned: 0 });

const typeOf = (mime) => {
  const m = String(mime || '').toLowerCase();
  if (m.includes('flac')) return 'FLAC';
  if (m.includes('mpeg') || m.includes('mp3')) return 'MP3';
  if (m.includes('mp4') || m.includes('aac') || m.includes('m4a')) return 'M4A';
  if (m.includes('ogg') || m.includes('opus')) return 'OGG';
  if (m.includes('wav')) return 'WAV';
  return m.split('/')[1]?.toUpperCase() || 'Audio';
};

export function phoneTrack(s) {
  return {
    id: 'loc:' + s.id,
    title: s.title || 'Untitled song',
    artist: s.artist || 'Unknown artist',
    artistId: null,
    album: s.album || 'On this phone',
    albumId: null,
    artwork: s.art ? Capacitor.convertFileSrc(s.art) : null,
    nativeArt: s.art || null, // for Android's notification and lock screen
    duration: Number(s.duration) || 0,
    src: s.uri,
    genre: s.genre || '',
    year: s.year || '',
    local: true,
    format: typeOf(s.mime),
    size: s.size || 0,
    added: s.added || 0,
  };
}

let scanning = null;
// ask: show Android's permission question if it hasn't been answered yet.
export function scanPhone({ ask = false } = {}) {
  if (!LocalMusic) return Promise.resolve();
  if (scanning) return scanning;
  scanning = (async () => {
    try {
      let p = await LocalMusic.status();
      if (!p.granted && ask) {
        phoneMusic.set({ status: 'asking' });
        p = await LocalMusic.request();
      }
      if (!p.granted) return phoneMusic.set({ status: 'denied', error: null });
      phoneMusic.set({ status: phoneMusic.get().songs.length ? 'ready' : 'scanning' });
      const { songs } = await LocalMusic.scan();
      phoneMusic.set({ status: 'ready', songs: (songs || []).map(phoneTrack), error: null, scanned: Date.now() });
    } catch (e) {
      phoneMusic.set({ status: e?.code === 'permission' ? 'denied' : 'error', error: e?.message || "Couldn't read the music on this phone" });
    } finally {
      scanning = null;
    }
  })();
  return scanning;
}
