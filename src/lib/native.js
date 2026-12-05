// Android app only: status bar colours, the phone's Back button, and the
// media notification / lock-screen / headphone controls.
import { registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { MediaSession } from '@capgo/capacitor-media-session';
import { next, player, prev, seek, togglePlay } from '../state/player.js';
import { closeNowPlaying, exitFullscreen, ui } from '../state/ui.js';
import { IS_ANDROID, IS_IOS } from './server.js';

async function setupStatusBar() {
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setStyle({ style: Style.Dark }); // light icons on Neevora's dark colours
    await StatusBar.setBackgroundColor({ color: '#0d0115' });
  } catch {
    /* older Android versions: keep the default */
  }
}

// Back: close the full-screen player, then the player sheet, then go back a
// page. On the home page it sends Neevora to the background (music keeps playing).
function setupBackButton() {
  App.addListener('backButton', () => {
    const s = ui.get();
    // An open pop-up (share, lyrics card, recap…) closes first: its ✕ button, or a click outside it.
    const pops = document.querySelectorAll('.dialog, .recap-story, .karaoke');
    const top = pops[pops.length - 1];
    if (top) {
      const x = top.querySelector('.dialog-x, .recap-close, .karaoke-close');
      if (x) return x.click();
      return top.click();
    }
    if (s.menu) return ui.set({ menu: null });
    if (s.npFull) return exitFullscreen();
    if (s.npOpen) return closeNowPlaying();
    const home = !location.hash || location.hash === '#/' || location.hash === '#';
    if (!home) return history.back();
    App.minimizeApp();
  });
}

// Mirror what's playing to Android's media controls. Songs played by Android's
// own media player (src/lib/nativeAudio.js) have their own controls, so this
// one steps aside while they play.
function setupMediaControls() {
  const handlers = {
    play: () => !player.get().playing && togglePlay(),
    pause: () => player.get().playing && togglePlay(),
    nexttrack: () => next(),
    previoustrack: () => prev(),
    seekto: (d) => d.seekTime != null && seek(d.seekTime),
    stop: () => player.get().playing && togglePlay(),
  };
  for (const [action, fn] of Object.entries(handlers)) {
    MediaSession.setActionHandler({ action }, fn).catch(() => {});
  }

  let lastId = null;
  let lastPlaying = null;
  let lastPos = 0;
  let lastNative = false;
  player.subscribe(() => {
    const s = player.get();
    const t = s.queue[s.index];
    // A song is being prepared: wait to see where it plays before changing anything.
    if (!s.mode && s.loading) return;
    if (s.native !== lastNative) {
      lastNative = s.native;
      lastPlaying = null;
      lastId = null; // send the song details again afterwards
    }
    if (s.native) {
      if (lastPlaying !== 'off') MediaSession.setPlaybackState({ playbackState: 'none' }).catch(() => {});
      lastPlaying = 'off';
      return;
    }
    if (t && t.id !== lastId) {
      lastId = t.id;
      MediaSession.setMetadata({
        title: t.title,
        artist: t.artist,
        album: t.album || 'Neevora',
        artwork: t.artwork ? [{ src: t.artwork, sizes: '600x600', type: 'image/jpeg' }] : [],
      }).catch(() => {});
    }
    if (s.playing !== lastPlaying) {
      lastPlaying = s.playing;
      MediaSession.setPlaybackState({ playbackState: t ? (s.playing ? 'playing' : 'paused') : 'none' }).catch(() => {});
    }
    // Keep the notification's progress bar in step (about once a second, or on a jump).
    const now = Date.now();
    if (s.duration > 0 && (now - lastPos > 1000 || !s.playing)) {
      lastPos = now;
      MediaSession.setPositionState({
        duration: s.duration,
        position: Math.min(s.time || 0, s.duration),
        playbackRate: s.playing ? 1 : 0,
      }).catch(() => {});
    }
  });
}

/* ---------- Picture-in-picture for YouTube songs ----------
   YouTube's player must stay on screen while it plays. So instead of stopping
   when the listener leaves Neevora, a playing YouTube song continues in a small
   floating video window (Android's picture-in-picture). Neev's own songs don't
   need it: they keep playing in the background as they are. */
export const Pip = registerPlugin('NeevoraPip');
function setupPictureInPicture() {
  if (!IS_ANDROID) return; // Android only
  let on = null;
  player.subscribe(() => {
    const s = player.get();
    const want = s.mode === 'yt' && s.playing;
    if (want === on) return;
    on = want;
    Pip.setEnabled({ enabled: want }).catch(() => {});
  });
  Pip.addListener('pipChange', ({ pip }) => {
    document.documentElement.classList.toggle('in-pip', !!pip);
  }).catch(() => {});
}

/* ---------- Shared playlist links ----------
   A link or QR code like https://neevora.neevora.workers.dev/join/<id>?k=<key>
   opens the app (AndroidManifest.xml); show that playlist. */
function openJoinLink(url) {
  try {
    const u = new URL(url);
    const m = /^\/join\/([a-f0-9]{10})$/.exec(u.pathname);
    if (!m) return;
    const k = u.searchParams.get('k');
    location.hash = '#/join/' + m[1] + (k && /^[a-f0-9]{32}$/.test(k) ? '/' + k : '');
  } catch {
    /* not a link Neevora knows */
  }
}
function setupLinks() {
  App.addListener('appUrlOpen', ({ url }) => openJoinLink(url));
  App.getLaunchUrl()
    .then((r) => r?.url && openJoinLink(r.url))
    .catch(() => {});
}

export function initNative() {
  document.documentElement.classList.add('is-app');
  // First screen drawn (two frames after start): Android can drop its launch screen.
  if (IS_ANDROID) requestAnimationFrame(() => requestAnimationFrame(() => registerPlugin('NeevoraUpdater').ready().catch(() => {})));
  if (IS_IOS) document.documentElement.classList.add('is-ios');
  setupStatusBar();
  setupBackButton();
  setupMediaControls();
  setupPictureInPicture();
  setupLinks();
  // Android Auto and the wake-up alarm: songs Android can play on its own.
  if (IS_ANDROID) setTimeout(() => import('./nativeSongs.js').then((m) => m.startNativeLibrarySync()), 4000);
}

// Android's own Google account picker (Credential Manager), for signing in.
// Returns { idToken } for Firebase; see GoogleSignInPlugin.java.
export const GoogleSignIn = registerPlugin('NeevoraGoogle');
