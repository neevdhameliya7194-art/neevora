// The Neevora player. Engines behind one interface:
//  - "yt":      full-length song in YouTube's official embedded player
//  - "preview": 30-second preview from Apple, in an <audio> element
//  - "own":     a full song file (Audius, Community, Originals, your songs), in
//               the <audio> element, or in the Android app in Android's own
//               media player (Media3), so it keeps playing with the screen off.
//
// Which source plays a catalog song is decided automatically: the artist's own
// upload on Audius when there is a reliable match (it can play in the
// background), otherwise YouTube's player (only while Neevora is on screen).
import { createStore, load, save } from '../lib/store.js';
import { api } from '../lib/api.js';
import { shuffled } from '../lib/format.js';
import { config, settings } from './settings.js';
import { pushRecent } from './library.js';
import { uploadSrc } from './uploads.js';
import { songAudioUrl } from '../lib/community.js';
import { nowPlayingVisible, openNowPlaying, showSongPopup, toast } from './ui.js';
import { prepare as prepareSound, routed as routedToSound, sound } from './sound.js';
import { IS_NATIVE } from '../lib/server.js';
import { NativeAudio } from '../lib/nativeAudio.js';
import { Cast, cast, castUrl } from '../lib/cast.js';
import { audiusFor, canMatch, forgetMatch, prefetchMatch } from './match.js';
import { noteSkip, skipReason } from './signals.js';
import { freshForAutoplay } from './recommend.js';
import { isPrivate } from './history.js';
import { downloadedSrc, isDownloaded } from './downloads.js';
import { addEstimate, maybeWarnMobile, net, RETRY_DELAYS, setNotifier, streamBlock } from './network.js';

setNotifier(toast);

// Ways to keep a queue going, by where it came from (e.g. Neevora Flow adds
// more songs when a few are left): queueHooks.extend[source] = async () => {}.
export const queueHooks = { extend: {} };

// Listen together: in a friend's room, the buttons act on the room, not just
// this device (state/together.js). `handle` returns true when it dealt with it.
export const remote = { handle: null };
const taken = (action, arg) => Boolean(remote.handle?.(action, arg));

const saved = load('neevora.player', { volume: 0.8, queue: [], index: -1, shuffle: false, repeat: 'off' });

export const player = createStore({
  queue: saved.queue || [],
  index: saved.index ?? -1,
  original: null, // queue order before shuffling
  source: null, // key of the list the queue came from (album:123, liked, ...)
  playing: false,
  loading: false,
  mode: null, // 'yt' | 'preview' | 'own' (Neevora Originals, full songs) | null
  native: false, // 'own' song playing in Android's media player (not the web view)
  via: null, // 'audius' when a catalog song is playing from the artist's Audius upload
  match: null, // { link, artist } of that Audius upload
  videoId: null,
  time: 0,
  duration: (saved.queue?.[saved.index]?.duration || 0) / 1000,
  volume: saved.volume,
  muted: false,
  shuffle: saved.shuffle,
  repeat: saved.repeat, // 'off' | 'all' | 'one'
  notice: null,
});

// Saved when the queue, the song, volume, shuffle or repeat change. (Not on
// every position update: those come twice a second while music plays, and
// would keep putting the save off, so a restart could bring back an old queue.)
let saveTimer;
let lastSaved = null;
player.subscribe(() => {
  const s = player.get();
  const keep = [s.queue, s.index, s.volume, s.shuffle, s.repeat];
  if (lastSaved && keep.every((v, i) => v === lastSaved[i])) return;
  lastSaved = keep;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const now = player.get();
    save('neevora.player', { volume: now.volume, queue: now.queue.slice(0, 300), index: now.index, shuffle: now.shuffle, repeat: now.repeat });
  }, 300);
});

const get = player.get;
const set = player.set;

// Where the listener was in the song, so Neevora picks up from there after a
// restart (saved every few seconds while music plays).
const POS_KEY = 'neevora.player.pos';
let restorePos = load(POS_KEY, { id: null, time: 0 });
if (restorePos.id && saved.queue?.[saved.index]?.id === restorePos.id) player.set({ time: restorePos.time });
else restorePos = { id: null, time: 0 };
let lastPosSave = 0;
player.subscribe(() => {
  const s = get();
  const t = s.queue[s.index];
  if (!t || !s.playing || Date.now() - lastPosSave < 5000) return;
  lastPosSave = Date.now();
  save(POS_KEY, { id: t.id, time: Math.floor(s.time) });
});
export const currentTrack = () => get().queue[get().index] || null;
// Long talks, podcast episodes and audiobooks pick up where you left off, even
// days later and after other songs (songs always start from the beginning).
// Not saved while listening privately.
const LONG = 20 * 60; // seconds
const SPOTS_KEY = 'neevora.resume';
const spots = load(SPOTS_KEY, {});
let lastSpotSave = 0;
player.subscribe(() => {
  const s = get();
  const t = s.queue[s.index];
  const len = s.duration || (t?.duration || 0) / 1000;
  if (!t || !s.playing || len < LONG || isPrivate(t) || Date.now() - lastSpotSave < 10000) return;
  lastSpotSave = Date.now();
  // Finished (or nearly): next time it starts from the beginning.
  if (s.time > len - 60) delete spots[t.id];
  else if (s.time >= 30) spots[t.id] = { t: Math.floor(s.time), d: Math.round(len), at: Date.now() };
  else return;
  const keep = Object.entries(spots).sort((a, b) => b[1].at - a[1].at).slice(0, 200);
  save(SPOTS_KEY, Object.fromEntries(keep));
});
// Where to start a long item (0: from the beginning).
export const resumeSpot = (track) => (track && spots[track.id]?.d >= LONG ? spots[track.id].t : 0);
export function forgetSpot(id) {
  if (!spots[id]) return;
  delete spots[id];
  save(SPOTS_KEY, spots);
}


/* ---------------- Preview engine (<audio>) ---------------- */

const audio = new Audio();
audio.preload = 'auto';
audio.crossOrigin = 'anonymous'; // lets the equalizer process Apple's previews
// Neevora plays previews and its own Originals itself, in this <audio>.
const isPreview = () => (get().mode === 'preview' || get().mode === 'own') && !get().native;
audio.addEventListener('timeupdate', () => {
  if (!isPreview()) return;
  set({ time: audio.currentTime });
  if (settings.get().fade) applyVolume();
});
// Turning the equalizer on while a preview plays takes effect straight away.
sound.subscribe(() => isPreview() && prepareSound(audio));
audio.addEventListener('loadedmetadata', () => isPreview() && set({ duration: audio.duration }));
audio.addEventListener('playing', () => isPreview() && set({ playing: true, loading: false }));
audio.addEventListener('pause', () => isPreview() && set({ playing: false }));
audio.addEventListener('waiting', () => isPreview() && set({ loading: true }));
audio.addEventListener('ended', () => isPreview() && onEnded());
audio.addEventListener('error', () => {
  if (!isPreview() || !audio.getAttribute('src')) return;
  onStreamError({ network: audio.error?.code === 2 }); // 2 = MEDIA_ERR_NETWORK
});

// A full song file failed. A dropped connection is retried (Network Rescue);
// otherwise an Audius match falls back to YouTube (once).
function onStreamError(info = {}) {
  const t = currentTrack();
  const at = get().time;
  set({ playing: false, loading: false });
  if (t && (info.network || offline())) return rescue(t, at);
  if (get().via === 'audius' && t) {
    forgetMatch(t);
    return fallbackToYouTube(t);
  }
  if (t) failedSongs.add(t.id);
  set({ notice: "This song couldn't be played" });
}

function playPreview(track, resumeAt = 0) {
  if (!track.preview) {
    set({ mode: null, loading: false, playing: false, notice: 'No playable version of this song was found' });
    return;
  }
  set({ mode: 'preview', videoId: null, duration: 30, loading: true });
  audio.crossOrigin = 'anonymous'; // back on after a podcast (the equalizer reads previews)
  audio.src = track.preview;
  startAt(resumeAt);
  prepareSound(audio);
  applyRate();
  applyVolume();
  const mine = token; // a newer song may have taken over by the time this fails
  audio.play().catch(() => mine === token && audio.paused && set({ playing: false, loading: false }));
}

// Full song files: Neevora Originals, Audius, Community and your own songs.
function playOwn(track, resumeAt = 0) {
  // In the Android app, songs streamed from the internet play in Android's media
  // player: background playback, lock-screen, notification and Bluetooth controls.
  // Songs stored on the phone (content://) play there too.
  // Casting to a TV or speaker: songs it can reach play there.
  if (cast.get().connected && castUrl(track)) return playCast(track, resumeAt);
  // Neevora Originals inside the Android app: Android's own player plays the
  // copy built into the app (background play; no competition with animations).
  if (NativeAudio && bundled(track.src) !== track.src) track = { ...track, src: bundled(track.src) };
  const useNative = Boolean(NativeAudio) && /^(https:\/\/|content:\/\/media\/|file:\/\/|asset:\/\/\/public\/media\/)/.test(track.src || '');
  set({ mode: 'own', native: useNative, cast: false, videoId: null, duration: track.duration / 1000, loading: true, notice: null });
  if (useNative) return playNative(track, resumeAt);
  // Most podcast hosts don't allow the cross-site reading the equalizer needs:
  // a podcast plays without it. (Once the equalizer is attached to the player it
  // stays attached; then the podcast is asked for with permission, and if its
  // host refuses, the listener is told why.)
  const pod = /^pod:/.test(track.id || '');
  const eqOn = routedToSound(audio);
  audio.crossOrigin = pod && !eqOn ? null : 'anonymous';
  audio.src = track.src;
  startAt(resumeAt);
  if (!pod) prepareSound(audio);
  else if (eqOn) {
    const mine0 = token;
    audio.addEventListener(
      'error',
      () => mine0 === token && set({ loading: false, playing: false, notice: 'This podcast can’t play through the equalizer here. Set the equalizer to Flat and reload the page to hear it.' }),
      { once: true },
    );
  }
  applyRate();
  applyVolume();
  const mine = token; // a newer song may have taken over by the time this fails
  audio.play().catch(() => mine === token && audio.paused && set({ playing: false, loading: false }));
}

// Pick up from a position once the <audio> element knows the song's length.
function startAt(sec) {
  if (!(sec > 1)) return;
  audio.addEventListener(
    'loadedmetadata',
    () => {
      if (audio.duration > sec + 2) audio.currentTime = sec;
    },
    { once: true },
  );
}

/* ---------------- Android media player (Media3) ---------------- */

let nativeCounter = 0;
let nativeKey = ''; // which song the native player's messages belong to
// The next song, handed to Android's player early so it starts with no gap
// (or crossfades in): { id, index, trackId, via, match, track }.
let preloaded = null;
let crossIn = false; // this song came in by Android's crossfade (it did the fade-in)
let nativeVol = -1;
// Just after a jump, Android may still report the old position: ignore that.
let seekingTo = null; // { sec, until }
const isNative = () => get().mode === 'own' && get().native && !get().cast;

// A song playing inside the page (YouTube, or the web player) shares the page's
// work with the animations: the moving background holds still meanwhile (features3.css).
{
  const root = document.documentElement;
  let was = null;
  player.subscribe(() => {
    const s = get();
    const inPage = (s.playing || s.loading) && (s.mode === 'yt' || s.mode === 'preview' || (s.mode === 'own' && !s.native && !s.cast));
    if (inPage !== was) root.classList.toggle('web-audio', (was = inPage));
  });
}

/* ---------------- Cast engine (a TV or speaker plays the song: lib/cast.js) ---------------- */
let castKey = '';
const isCast = () => get().mode === 'own' && get().cast;
function playCast(track, resumeAt = 0) {
  const id = 'c' + ++nativeCounter;
  castKey = id;
  if (get().native) NativeAudio?.pause().catch(() => {});
  set({ mode: 'own', native: false, cast: true, videoId: null, duration: track.duration / 1000, loading: true, notice: null });
  Cast.load({ id, url: castUrl(track), ...lockScreenInfo(track), position: resumeAt > 1 ? resumeAt : 0 }).catch(() => id === castKey && isCast() && onStreamError());
}
if (Cast) {
  Cast.addListener('status', (e) => {
    if (!isCast() || e.id !== castKey) return;
    if (e.ended) return onEnded();
    if (e.error) return onStreamError();
    const patch = { playing: !!e.playing, loading: !!e.loading };
    if (e.duration > 0) patch.duration = e.duration;
    if (typeof e.time === 'number') patch.time = e.time;
    set(patch);
  });
  // Connected: the song playing moves to the TV. Disconnected: it carries on here.
  let was = cast.get().connected;
  cast.subscribe(() => {
    const now = cast.get().connected;
    if (now === was) return;
    was = now;
    const s = get();
    if (s.index < 0 || !currentTrack()) return;
    if (now && s.mode === 'own' && castUrl(currentTrack())) {
      toast(`Playing on ${cast.get().device || 'your TV'}`);
      loadIndex(s.index, { resumeAt: s.time });
    } else if (!now && s.cast) {
      toast('Back on this phone');
      loadIndex(s.index, { resumeAt: s.time });
    }
  });
}

// What the notification and lock screen show. Private Vault songs stay private there.
function lockScreenInfo(track) {
  if (track.vault && settings.get().vaultHideLock !== false) return { title: 'Private listening', artist: 'Neevora', album: 'Neevora', artwork: '' };
  return {
    title: track.title || '',
    artist: track.artist || '',
    album: track.album || 'Neevora',
    // Songs on this phone: the cover file Android made (the page's copy is a web-view address).
    artwork: track.nativeArt || (/^https:\/\//.test(track.artwork || '') && !/^https:\/\/localhost\//.test(track.artwork) ? track.artwork : ''),
  };
}

function playNative(track, resumeAt = 0) {
  const id = 'p' + ++nativeCounter;
  nativeKey = id;
  preloaded = null;
  crossIn = false;
  seekingTo = resumeAt > 1 ? { sec: resumeAt, until: Date.now() + 4000 } : null;
  nativeVol = volumeNow();
  NativeAudio.play({ id, url: track.src, ...lockScreenInfo(track), volume: nativeVol, rate: settings.get().speed || 1 })
    .then(() => resumeAt > 1 && id === nativeKey && NativeAudio.seek({ sec: resumeAt }))
    .then(() => id === nativeKey && preloadNext())
    .catch(() => id === nativeKey && isNative() && onStreamError());
}

// Hands the next song to Android's player while this one plays (gapless, or a
// crossfade when "Crossfade" is on). Only songs Android plays itself; songs
// that need YouTube are started by the page as before.
let preloadSeq = 0;
function clearPreload() {
  preloadSeq++;
  if (!preloaded) return;
  preloaded = null;
  NativeAudio?.clearNext?.().catch(() => {});
}
async function preloadNext() {
  const s = get();
  if (!NativeAudio?.preloadNext || !isNative() || settings.get().gapless === false || s.repeat === 'one' || s.sleepAt === 'end') return clearPreload();
  const i = nextIndex(s.index + 1, false);
  if (i < 0) return clearPreload();
  let t = s.queue[i];
  if ((t.explicit && settings.get().noExplicit) || t.missing || (needsNetwork(t) && !isDownloaded(t.id) && (offline() || streamBlock()))) return clearPreload();
  const mine = ++preloadSeq;
  try {
    if (isDownloaded(t.id)) t = await fromDownloads(t);
    else if (t.id?.startsWith('up:') || (!t.src && /^(aud|own|com|loc):/.test(t.id || ''))) t = await withSource(t);
    let src = bundled(t.src);
    let via = null;
    let match = null;
    if (!src && canMatch(t) && !settings.get().dataSaver) {
      const found = await audiusFor(t);
      if (found) {
        src = found.src;
        via = 'audius';
        match = { link: found.link, artist: found.artist };
      }
    }
    if (mine !== preloadSeq || get().index !== s.index || get().queue[i]?.id !== t.id || !isNative()) return;
    if (!/^(https:\/\/|content:\/\/media\/|file:\/\/|asset:\/\/\/public\/media\/)/.test(src || '')) return clearPreload();
    const id = 'p' + ++nativeCounter;
    preloaded = { id, index: i, trackId: t.id, via, match, track: { ...t, src } };
    await NativeAudio.preloadNext({ id, url: src, ...lockScreenInfo(t) });
  } catch {
    if (mine === preloadSeq) preloaded = null;
  }
}
// The queue changed under a preloaded song (removed, reordered, shuffled): prepare again.
let preloadQueue = null;
player.subscribe(() => {
  const s = get();
  if (s.queue === preloadQueue) return;
  preloadQueue = s.queue;
  if (preloaded && (s.queue[preloaded.index]?.id !== preloaded.trackId || nextIndex(s.index + 1, false) !== preloaded.index)) {
    clearPreload();
    setTimeout(preloadNext, 50);
  }
});

if (NativeAudio) {
  // Moved on to a song that plays elsewhere (YouTube, preview, nothing): clear
  // Android's player and its notification.
  let held = false;
  player.subscribe(() => {
    const s = get();
    if (s.native) held = true;
    else if (held && (s.mode || !s.loading)) {
      held = false;
      NativeAudio.stop().catch(() => {});
    }
  });
  NativeAudio.addListener('state', (e) => {
    if (!isNative() || e.id !== nativeKey) return;
    if (e.ended) return onEnded();
    const patch = { playing: !!e.playing, loading: !!e.loading };
    if (e.duration > 0) patch.duration = e.duration;
    const stale = seekingTo && Date.now() < seekingTo.until && Math.abs(e.time - seekingTo.sec) > 2;
    if (typeof e.time === 'number' && !stale) patch.time = e.time;
    set(patch);
    if (settings.get().fade || typeof get().sleepAt === 'number') applyVolume();
  });
  NativeAudio.addListener('error', (e) => {
    if (isNative() && e.id === nativeKey) onStreamError({ network: Boolean(e.network) });
  });
  // Android moved on to the song handed to it early (gapless or crossfade).
  NativeAudio.addListener('advanced', (e) => {
    const p = preloaded;
    if (!isNative()) return;
    if (!p || e.id !== p.id) {
      // Android moved on to a song handed to it earlier that the page has since let
      // go of (the queue changed at that moment). Its messages would be ignored and
      // the player would look stuck: play what's really next instead.
      const num = (id) => Number(String(id || '').slice(1)) || 0;
      if (num(e.id) > num(nativeKey)) {
        preloaded = null;
        const i = nextIndex(get().index + 1, true);
        return i >= 0 ? loadIndex(i, ANNOUNCE) : NativeAudio.stop().catch(() => {});
      }
      return;
    }
    preloaded = null;
    const s = get();
    if (s.queue[p.index]?.id !== p.trackId) {
      // The queue changed at the last moment: play what's really next.
      const i = nextIndex(s.index + 1, true);
      return i >= 0 ? loadIndex(i, ANNOUNCE) : NativeAudio.stop().catch(() => {});
    }
    ++token;
    nativeKey = p.id;
    crossIn = (settings.get().fade || 0) > 0;
    seekingTo = null;
    waiting = null;
    rescueState = null;
    set({ index: p.index, mode: 'own', native: true, via: p.via, match: p.match, videoId: null, time: 0, duration: p.track.duration / 1000, loading: false, playing: true, notice: null });
    songStarted(p.track, p.index, true);
    prefetchMatch(get().queue[p.index + 1]);
    preloadNext();
  });
  // Crossfade length (0 = gapless) for Android's player.
  const transition = () => NativeAudio.setTransition?.({ crossfade: settings.get().gapless === false ? 0 : settings.get().fade || 0 }).catch(() => {});
  transition();
  settings.subscribe(transition);
  // Next / previous from the notification, lock screen or Bluetooth headphones.
  // ("prev" arrives only when the song is near its start: Android restarts it otherwise.)
  NativeAudio.addListener('remote', (e) => {
    if (e.action !== 'prev') return next();
    const i = get().index;
    return i > 0 ? loadIndex(i - 1, ANNOUNCE) : seek(0);
  });
  // The page just started while Android's player kept going: Android closed the
  // page's process to free memory (MainActivity starts the page again). Pick up
  // the song that's playing, at its place, instead of showing it stopped.
  NativeAudio.current?.()
    .then((c) => {
      if (!c?.id || c.ended) return;
      // Playing on its own (Android Auto, the wake-up alarm): leave it be.
      if (c.standalone || !/^p\d+$/.test(c.id)) return;
      // New messages to Android must count on from the ones before the restart.
      const n = Number(String(c.id).slice(1)) || 0;
      if (n > nativeCounter) nativeCounter = n;
      const s = get();
      if (s.mode || s.native || s.loading) return; // something else has started already
      const same = (t) => t && (t.vault ? c.title === 'Private listening' : t.title === c.title && (t.artist || '') === c.artist);
      const near = [s.index, s.index + 1, s.index - 1].filter((i) => i >= 0 && i < s.queue.length);
      let i = near.find((k) => same(s.queue[k]));
      if (i === undefined) i = s.queue.findIndex(same);
      if (i < 0) return NativeAudio.stop().catch(() => {}); // a song the page no longer knows: don't leave it playing unseen
      ++token;
      nativeKey = c.id;
      preloaded = null;
      restorePos = { id: null, time: 0 };
      set({ index: i, mode: 'own', native: true, via: null, match: null, videoId: null, time: c.time || 0, duration: c.duration || s.queue[i].duration / 1000, loading: !!c.loading, playing: !!c.playing, notice: null });
      preloadNext();
    })
    .catch(() => {});
}

/* ---------------- YouTube engine (IFrame Player API) ---------------- */

let ytHost = null;
let yt = null;
let ytApi = null;
let ytReady = null;
let ytCandidates = [];
let ytTimer = null;

export function attachYouTubeHost(el) {
  ytHost = el;
}

export function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve();
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      ytApi = null;
      reject(new Error('YouTube player failed to load'));
    };
    document.head.appendChild(s);
  });
  return ytApi;
}

export function warmUpYouTube() {
  if (config.get().youtube) loadYouTubeApi().catch(() => {});
}

function createYouTubePlayer(videoId, start = 0) {
  return loadYouTubeApi().then(
    () =>
      new Promise((resolve) => {
        const el = document.createElement('div');
        ytHost.replaceChildren(el);
        yt = new window.YT.Player(el, {
          width: '100%',
          height: '100%',
          videoId,
          playerVars: { autoplay: 1, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin, ...(start > 1 ? { start: Math.floor(start) } : {}) },
          events: {
            onReady: (e) => {
              applyVolume();
              e.target.playVideo();
              resolve();
            },
            onStateChange: onYouTubeState,
            onError: onYouTubeError,
          },
        });
      }),
  );
}

const isYT = () => get().mode === 'yt';

function onYouTubeState(e) {
  if (!isYT()) return;
  const S = window.YT.PlayerState;
  if (e.data === S.PLAYING) {
    set({ playing: true, loading: false, duration: yt.getDuration() || get().duration });
    applyRate();
    startTicker();
  } else if (e.data === S.PAUSED) {
    set({ playing: false, loading: false });
    stopTicker();
  } else if (e.data === S.BUFFERING) {
    set({ loading: true });
  } else if (e.data === S.ENDED) {
    stopTicker();
    onEnded();
  } else if (e.data === S.CUED) {
    set({ loading: false, playing: false });
  }
}

// Videos from YouTube playlists that stopped playing, already looked up again.
const altTried = new Set();

function onYouTubeError() {
  if (!isYT()) return;
  const next = ytCandidates.shift();
  if (next) {
    set({ videoId: next });
    yt.loadVideoById(next);
  } else if (currentTrack()?.videoId && !altTried.has(currentTrack().videoId)) {
    // A video from a YouTube playlist that was removed, its channel closed, or
    // it's blocked here: look for another upload of it (talks and speeches are
    // often on several channels). Found ones are remembered for next time.
    const t = currentTrack();
    const my = token;
    const at = get().time;
    altTried.add(t.videoId);
    set({ loading: true, notice: 'This video isn’t available any more — looking for another upload…' });
    api
      .ytAlt(t)
      .catch(() => ({ videoIds: [] }))
      .then((r) => {
        if (my !== token || !isYT()) return;
        const ids = (r.videoIds || []).filter((v) => /^[\w-]{11}$/.test(v));
        if (!ids.length) return onYouTubeError();
        ytCache['alt:' + t.videoId] = ids;
        save('neevora.yt2', ytCache);
        ytCandidates = ids.slice(1);
        set({ videoId: ids[0], notice: 'Playing another upload of this video' });
        yt.loadVideoById(at > 1 ? { videoId: ids[0], startSeconds: Math.floor(at) } : ids[0]);
      });
  } else {
    const t = currentTrack();
    if (t?.preview) {
      playPreview(t);
      set({ notice: "Full version can't be embedded — playing a preview" });
    } else if (t) {
      // A YouTube-playlist song that won't play here: move on to the next one.
      skipUnplayable("This song can't be played here — skipping");
    }
  }
}

// Songs that couldn't be played this session (Queue Doctor lists them).
export const failedSongs = new Set();

function skipUnplayable(message) {
  const s = get();
  if (s.queue[s.index] && !/explicit|another device/i.test(message)) failedSongs.add(s.queue[s.index].id);
  set({ mode: null, loading: false, playing: false, notice: message });
  const index = s.index;
  setTimeout(() => {
    if (get().index === index && s.index < s.queue.length - 1) next(true);
  }, 1500);
}

function startTicker() {
  stopTicker();
  ytTimer = setInterval(() => {
    if (isYT() && yt?.getCurrentTime) {
      set({ time: yt.getCurrentTime() });
      if (settings.get().fade) applyVolume();
    }
  }, 250);
}
function stopTicker() {
  clearInterval(ytTimer);
  ytTimer = null;
}

/* ---------------- Finding the full-length video ---------------- */

const ytCache = load('neevora.yt2', {});
try {
  localStorage.removeItem('neevora.yt'); // matches from before artwork-only videos were preferred
} catch {
  /* ignore */
}
// The YouTube video for any song (used by "Play YouTube Mix").
export const youtubeIdsFor = (track) => (track.videoId ? Promise.resolve({ ids: [track.videoId] }) : videoIdsFor(track));

async function videoIdsFor(track) {
  // Matches are remembered separately for "cover art" and "music video" preference.
  const prefer = settings.get().videoPref === 'video' ? 'video' : 'art';
  const key = prefer === 'video' ? track.id + ':v' : track.id;
  if (ytCache[key]?.length) return { ids: ytCache[key] };
  try {
    const r = await api.youtube(track, prefer);
    const ids = r.videoIds || [];
    if (ids.length) {
      ytCache[key] = ids;
      save('neevora.yt2', ytCache);
    }
    return { ids, error: r.error };
  } catch (e) {
    if (e.status === 401) {
      // The server has no profile for this browser: show the welcome screen.
      window.dispatchEvent(new Event('neevora:need-profile'));
      return { ids: [], error: 'profile' };
    }
    return { ids: [], error: 'failed' };
  }
}

const ERRORS = {
  quota: "YouTube's daily limit is used up — playing previews until tomorrow",
  key: 'Your YouTube API key was rejected — check it in .env',
  accessNotConfigured: 'Enable "YouTube Data API v3" for your key in Google Cloud',
};

/* ---------------- Loading a song ---------------- */

// Offline: songs stored here still play (on this phone, your songs, and in the app Neev's songs).
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
const needsNetwork = (t) => !(t?.offline || /^(loc|up):/.test(t?.id || '') || /^(content|blob|file):/.test(t?.src || '') || (IS_NATIVE && /^own:/.test(t?.id || '')));
// Songs built into the Android app (Neevora Originals: /media/originals/…) are
// in the app package, where Android's player reads them as asset:///public/….
const bundled = (src) => (NativeAudio && IS_NATIVE && /^\/media\/[\w/.-]+$/.test(src || '') ? 'asset:///public' + src : src);

// A song saved in Downloads plays from its file (state/downloads.js).
async function fromDownloads(track) {
  if (!isDownloaded(track?.id)) return track;
  const src = await downloadedSrc(track.id);
  return src ? { ...track, src, offline: true } : track;
}
const OFFLINE_NOTE = "You're offline. This song needs the internet; songs on your phone still play.";

let token = 0;
function stopEngines() {
  stopTicker();
  audio.pause();
  // Only paused: if the next song plays there too, the notification stays put.
  if (get().native) NativeAudio.pause().catch(() => {});
  if (get().cast) Cast.pause().catch(() => {});
  if (ytReady && yt?.stopVideo) {
    try {
      yt.stopVideo();
    } catch {
      /* player not ready yet */
    }
  }
}

const ANNOUNCE = { announce: true }; // song changed without the listener picking it: may show the pop-up

// Songs rebuilt from play history (e.g. the "On Repeat" mix) don't carry their
// audio address: put it back for Audius songs and Neevora Originals.
async function withSource(track) {
  // Your songs: the file on this device (its address changes every visit).
  if (track.id?.startsWith('up:')) {
    const { missing, ...rest } = track; // eslint-disable-line no-unused-vars
    const src = await uploadSrc(track.id.slice(3)).catch(() => null);
    return src ? { ...rest, src } : { ...rest, src: null, missing: true };
  }
  if (track.src) return track;
  // Songs on this phone: Android's media library address.
  if (track.id?.startsWith('loc:')) return { ...track, src: 'content://media/external/audio/media/' + track.id.slice(4) };
  if (track.id?.startsWith('com:')) return { ...track, src: songAudioUrl(track.id.slice(4)) };
  if (track.id?.startsWith('aud:')) {
    return { ...track, audius: true, src: `https://api.audius.co/v1/tracks/${encodeURIComponent(track.id.slice(4))}/stream?app_name=NEEVORA` };
  }
  if (track.id?.startsWith('own:')) {
    const mine = await api.originals().catch(() => null);
    const hit = mine?.tracks?.find((t) => t.id === track.id);
    if (hit) return { ...track, src: hit.src, original: true };
  }
  return track;
}

// Bookkeeping when a song starts, however it started.
function songStarted(track, index, announce) {
  if (!isPrivate(track)) pushRecent(track);
  setMediaSession(track);
  if (announce && settings.get().songPopup && !nowPlayingVisible()) showSongPopup(track);
  // A queue that keeps itself going (Neevora Flow): top it up when a few songs are left.
  const s = get();
  const extend = queueHooks.extend[s.source];
  if (extend && s.queue.length - index <= 4) extend();
}

async function loadIndex(index, { announce = false, resumeAt = 0, rescuing = false } = {}) {
  let track = get().queue[index];
  if (!track) return;
  if (!rescuing) rescueState = null;
  clearPreload();
  // Downloaded: play the file on this device (kept out of the saved queue: its address can change).
  if (isDownloaded(track.id)) track = await fromDownloads(track);
  else if (track.id?.startsWith('up:') || (!track.src && /^(aud|own|com|loc):/.test(track.id || ''))) {
    track = await withSource(track);
    const queue = get().queue.slice();
    if (queue[index]?.id === track.id) {
      queue[index] = track;
      set({ queue });
    }
  }
  // A long talk or episode heard part-way before: carry on from there.
  if (!resumeAt && !rescuing && resumeSpot(track) > 1) {
    resumeAt = resumeSpot(track);
    toast(`Picking up where you left off (${Math.floor(resumeAt / 60)}:${String(resumeAt % 60).padStart(2, '0')})`);
  }
  const my = ++token;
  stopEngines();
  set({ index, mode: null, native: false, cast: false, via: null, match: null, videoId: null, time: resumeAt > 1 ? resumeAt : 0, duration: track.duration / 1000, loading: true, playing: false, notice: null });
  waiting = null;
  resumeOnline = null;
  restorePos = { id: null, time: 0 };

  // "Skip explicit songs" is on: move past this one.
  if (track.explicit && settings.get().noExplicit) {
    return skipUnplayable('Skipped an explicit song');
  }

  songStarted(track, index, announce);

  // A song added on another device (or removed from this one).
  if (track.missing) return skipUnplayable('That song is on another device');

  // No internet: only songs stored here can play. Back online, it starts by itself.
  if (offline() && needsNetwork(track)) {
    if (announce) return skipUnplayable(OFFLINE_NOTE);
    resumeOnline = index;
    return set({ loading: false, playing: false, notice: OFFLINE_NOTE });
  }
  // Data Saver: Wi-Fi only, or this month's mobile budget is used up.
  const block = needsNetwork(track) ? streamBlock() : null;
  if (block) return set({ loading: false, playing: false, notice: block });
  if (needsNetwork(track)) maybeWarnMobile();

  // Neevora Originals play in full from this server (Data saver too: it's our own file).
  if (track.src) {
    playOwn(track, resumeAt);
    return prefetchNext(index);
  }

  // A catalog song: the artist's own upload on Audius comes first (it keeps
  // playing in the background). Data saver keeps to 30-second previews.
  if (canMatch(track) && !settings.get().dataSaver) {
    const found = await audiusFor(track);
    if (my !== token) return;
    if (found) {
      set({ via: 'audius', match: { link: found.link, artist: found.artist } });
      playOwn({ ...track, src: found.src }, resumeAt);
      return prefetchNext(index);
    }
  }
  prefetchNext(index);
  return playYouTube(track, my, resumeAt);
}

// Look the next song's Audius version up early (skipped when Data Saver asks
// for lighter use).
function prefetchNext(index) {
  if (!settings.get().liteData) prefetchMatch(get().queue[index + 1]);
}

/* ---------------- Network Rescue ---------------- */
// A dropped connection: try again after 2, 4, 8, 16 and 30 seconds (or as soon
// as the connection is back), from the same spot in the song. Then stop and
// let the listener press play: no endless retrying, no data wasted.
let rescueState = null; // { index, id, at, tries, timer }
let resumeOnline = null; // a song waiting for the internet to come back

function rescue(track, at) {
  const index = get().index;
  const r = rescueState && rescueState.id === track.id && rescueState.index === index ? rescueState : { index, id: track.id, at: 0, tries: 0 };
  if (at > 1) r.at = at;
  clearTimeout(r.timer);
  if (r.tries >= RETRY_DELAYS.length) {
    rescueState = null;
    restorePos = { id: track.id, time: r.at };
    return set({ loading: false, playing: false, notice: "Couldn't reconnect. Press play to try again; Neevora picks up where you left off." });
  }
  const wait = RETRY_DELAYS[r.tries++];
  rescueState = r;
  set({ loading: false, playing: false, notice: `Connection lost. Trying again in ${wait} seconds…` });
  r.timer = setTimeout(retryNow, wait * 1000);
}

function retryNow() {
  const r = rescueState;
  if (!r) return;
  clearTimeout(r.timer);
  if (get().index !== r.index || currentTrack()?.id !== r.id) {
    rescueState = null;
    return;
  }
  if (offline()) return rescue(currentTrack(), r.at);
  loadIndex(r.index, { resumeAt: r.at, rescuing: true });
}

function backOnline() {
  if (offline()) return;
  if (rescueState) return retryNow();
  const s = get();
  if (resumeOnline != null && s.index === resumeOnline && !s.mode && !s.playing) {
    resumeOnline = null;
    loadIndex(s.index, { resumeAt: s.time });
  }
}
addEventListener('online', backOnline);
let wasOnline = net.get().online;
net.subscribe(() => {
  const n = net.get();
  if (n.online && !wasOnline) setTimeout(backOnline, 800);
  wasOnline = n.online;
  // Moved onto mobile data with Wi-Fi only on (or the budget used up): pause streaming songs.
  const s = get();
  const t = currentTrack();
  if (s.playing && t && needsNetwork(t)) {
    const block = streamBlock();
    if (block) {
      togglePlay();
      set({ notice: block });
    }
  }
});

/* ---------------- Data estimates ---------------- */
// Listening time per kind of player, turned into an estimate every 15 seconds
// (Android's own player is measured instead).
let estSeconds = 0;
let estMode = null;
let estLast = null;
player.subscribe(() => {
  const s = get();
  const t = currentTrack();
  const kind = !s.playing || !t || !needsNetwork(t) ? null : s.mode === 'yt' ? 'yt' : s.mode === 'preview' ? 'preview' : s.mode === 'own' && !s.native ? 'own' : null;
  if (kind !== estMode) {
    if (estMode && estSeconds) addEstimate(estMode, estSeconds);
    estMode = kind;
    estSeconds = 0;
    estLast = s.time;
    return;
  }
  if (!kind) return;
  const step = s.time - (estLast ?? s.time);
  estLast = s.time;
  if (step > 0 && step < 3) estSeconds += step;
  if (estSeconds >= 15) {
    addEstimate(kind, estSeconds);
    estSeconds = 0;
  }
});

// The Audius version didn't play: YouTube instead (it's never retried for this song).
function fallbackToYouTube(track, resumeAt = 0) {
  const my = ++token;
  stopEngines();
  set({ mode: null, native: false, via: null, match: null, loading: true, playing: false, time: resumeAt > 1 ? resumeAt : 0, notice: null });
  playYouTube(track, my, resumeAt);
}

/* ---------------- Stuck-loading watchdog ---------------- */
// A song that keeps "loading" (a slow server, a stream that stopped sending)
// shouldn't spin forever: move to the other source, try again once, or stop
// with a clear note so a tap on play starts it again from the same spot.
const STUCK_LOOKUP = 30000; // finding where the song plays (slow connections take a while)
const STUCK_STREAM = 15000; // the song itself not starting / not moving
let moved = { at: Date.now(), token: -1, time: 0, mode: null };
let stuckTries = { id: null, n: 0 };
let heldPaused = false; // paused by the listener (a jump while paused may "load" for a while)
player.subscribe(() => {
  const s = get();
  if (token !== moved.token || s.playing) heldPaused = false;
  else if (s.mode && !s.loading) heldPaused = true;
  if (!s.loading || token !== moved.token || s.mode !== moved.mode || Math.abs(s.time - moved.time) > 0.2) {
    moved = { at: Date.now(), token, time: s.time, mode: s.mode };
  }
});
// Little internet: while the song's data is still arriving (however slowly) it
// isn't stuck. Keep waiting and say so, rather than starting over or switching
// to YouTube (which needs far more data).
const SLOW_NOTE = 'Slow connection: loading the song…';
let lastLoaded = { token: -1, amount: 0 };
async function stillArriving(s) {
  try {
    let amount = 0;
    if (s.mode === 'own' && s.native && NativeAudio?.loadInfo) {
      const i = await NativeAudio.loadInfo();
      if (i.bytesAgo >= 0 && i.bytesAgo < 5000) return true;
      amount = i.buffered || 0;
    } else if (s.mode === 'own' || s.mode === 'preview') {
      amount = audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0;
    } else if (s.mode === 'yt' && yt?.getVideoLoadedFraction) {
      amount = yt.getVideoLoadedFraction() * 1000;
    } else return false;
    const grew = lastLoaded.token === token && amount > lastLoaded.amount + 0.05;
    lastLoaded = { token, amount };
    return grew;
  } catch {
    return false;
  }
}
player.subscribe(() => {
  const s = get();
  if (s.notice === SLOW_NOTE && (s.playing || !s.loading)) queueMicrotask(() => get().notice === SLOW_NOTE && set({ notice: null }));
});
let checking = false;
let slowToldFor = null;
setInterval(async () => {
  const s = get();
  const t = currentTrack();
  if (checking || !s.loading || !t || token !== moved.token || heldPaused) return;
  const waited = Date.now() - moved.at;
  if (waited < 5000) return;
  const my = token;
  checking = true;
  const arriving = s.mode ? await stillArriving(s) : false;
  checking = false;
  if (my !== token || !get().loading) return;
  if (arriving) {
    moved.at = Date.now() - 5000; // patient: count from when the data stops
    if (!get().notice) set({ notice: SLOW_NOTE });
    if (slowToldFor !== t.id) {
      slowToldFor = t.id; // once per song, also outside Now Playing
      toast('Slow connection: the song keeps loading and plays as soon as it can');
    }
    return;
  }
  if (waited < (!s.mode ? STUCK_LOOKUP : s.mode === 'yt' ? STUCK_LOOKUP + 5000 : STUCK_STREAM)) return;
  moved = { at: Date.now(), token, time: s.time, mode: s.mode };
  if (s.cast) return; // the TV reports its own problems (Cast "status")
  if (needsNetwork(t) && offline()) return rescue(t, s.time);
  if (s.mode === 'own' && s.via === 'audius') return fallbackToYouTube(t, s.time); // a slow Audius server
  if (s.mode === 'yt' && ytCandidates.length) return onYouTubeError();
  if (stuckTries.id !== t.id) stuckTries = { id: t.id, n: 0 };
  if (s.mode !== 'yt' && stuckTries.n++ < 1) return loadIndex(s.index, { resumeAt: s.time, rescuing: true });
  ++token;
  stopEngines();
  restorePos = { id: t.id, time: s.time };
  set({ mode: null, native: false, via: null, match: null, videoId: null, loading: false, playing: false, notice: 'This song is taking too long to load. Press play to try again.' });
}, 1000);

// YouTube's player must be on screen while it plays. In the Android app, a
// song that needs YouTube waits until Neevora is opened again (picture-in-
// picture counts as on screen).
let waiting = null;
const offScreen = () => IS_NATIVE && document.visibilityState === 'hidden' && !document.documentElement.classList.contains('in-pip');
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || waiting == null) return;
  const index = waiting;
  waiting = null;
  if (get().index === index && !get().mode) loadIndex(index);
});

async function playYouTube(track, my, resumeAt = 0) {
  // Songs from YouTube playlists already come with their video.
  if (track.videoId) {
    if (!config.get().youtube || settings.get().dataSaver) {
      return skipUnplayable(settings.get().dataSaver ? 'YouTube playlist songs need Full songs (Data saver is on)' : 'YouTube playlist songs need full songs turned on');
    }
  } else if (!config.get().youtube || settings.get().dataSaver) return playPreview(track);

  // A playlist video that stopped playing before: straight to the other upload found then.
  const { ids, error } = track.videoId ? { ids: ytCache['alt:' + track.videoId]?.length ? ytCache['alt:' + track.videoId] : [track.videoId] } : await videoIdsFor(track);
  if (my !== token) return;
  if (!ids.length) {
    // No profile on the server: ask for name and age (the welcome screen).
    if (error === 'profile') return set({ loading: false, playing: false, notice: 'Please tell us your name and age to listen' });
    // YouTube's daily limit is used up: a preview is the only way to hear anything today.
    if (error === 'quota') {
      playPreview(track);
      return set({ notice: ERRORS.quota });
    }
    // Couldn't reach Neevora's server: stop here rather than skipping every song
    // (it starts again by itself when the connection comes back).
    if (error === 'failed') {
      resumeOnline = get().index;
      return set({ loading: false, playing: false, notice: "Couldn't reach YouTube. Check your connection; Neevora tries again when you're back online." });
    }
    // Full songs come from YouTube only: if it isn't there, move on.
    return skipUnplayable(ERRORS[error] || `"${track.title}" isn't on YouTube — skipping to the next song`);
  }

  if (offScreen()) {
    waiting = get().index;
    return set({ mode: null, loading: false, playing: false, notice: 'This song plays from YouTube, which needs Neevora on screen. Open Neevora to keep listening.' });
  }
  ytCandidates = ids.slice(1);
  set({ mode: 'yt', videoId: ids[0] });
  try {
    if (!ytReady) {
      ytReady = createYouTubePlayer(ids[0], resumeAt);
      await ytReady;
    } else {
      await ytReady;
      if (my !== token) return;
      yt.loadVideoById(resumeAt > 1 ? { videoId: ids[0], startSeconds: Math.floor(resumeAt) } : ids[0]);
    }
  } catch {
    ytReady = null;
    if (my === token) playPreview(track);
    return;
  }
  // If the browser blocked autoplay, stop showing the spinner so the user can press play.
  setTimeout(() => {
    if (my === token && isYT() && !get().playing) set({ loading: false });
  }, 6000);
}

function onEnded() {
  // Sleep timer set to "end of this song".
  if (get().sleepAt === 'end') {
    set({ sleepAt: null, playing: false });
    toast('Sleep timer: goodnight 🌙');
    return;
  }
  if (get().repeat === 'one') {
    seekTo(0);
    resume();
  } else {
    next(true);
  }
}

/* ---------------- Public controls ---------------- */

export function playList(tracks, start = 0, source = null) {
  if (!tracks?.length || taken('song', tracks[start])) return;
  let queue = tracks.slice();
  let index = start;
  let original = null;
  if (get().shuffle) {
    original = queue;
    const first = queue[start];
    queue = [first, ...shuffled(queue.filter((_, i) => i !== start))];
    index = 0;
  }
  set({ queue, original, source });
  loadIndex(index);
  if (settings.get().npOnPlay) openNowPlaying();
}

// Start a list at a song and a moment in it (Listen together catching up).
export function playListAt(tracks, start = 0, resumeAt = 0, source = null) {
  if (!tracks?.length) return;
  set({ queue: tracks.slice(), original: null, source });
  loadIndex(start, { resumeAt });
}

export function playShuffled(tracks, source = null) {
  if (!tracks?.length) return;
  const start = Math.floor(Math.random() * tracks.length);
  if (taken('song', tracks[start])) return;
  set({ shuffle: true });
  playList(tracks, start, source);
}

export const playTrack = (track) => playList([track], 0, 'track:' + track.id);

function resume() {
  if (isYT() && yt) yt.playVideo();
  else if (isNative()) NativeAudio.resume().catch(() => {});
  else if (isPreview()) audio.play().catch(() => {});
}

export function togglePlay() {
  const s = get();
  if (!currentTrack() || taken('toggle')) return;
  if (isCast()) {
    (s.playing ? Cast.pause() : Cast.play()).catch(() => {});
  } else if (isNative()) {
    (s.playing ? NativeAudio.pause() : NativeAudio.resume()).catch(() => {});
  } else if (s.mode === 'yt' && yt?.getPlayerState) {
    if (s.playing) yt.pauseVideo();
    else yt.playVideo();
  } else if (s.mode === 'preview' || s.mode === 'own') {
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  } else {
    // Nothing loaded yet (e.g. just opened Neevora): pick up where the listener left off.
    const t = currentTrack();
    const at = restorePos.id === t.id ? restorePos.time : rescueState?.id === t.id ? rescueState.at : s.time > 1 ? s.time : 0;
    loadIndex(s.index, { resumeAt: at });
  }
}

export function seek(sec) {
  if (!taken('seek', sec)) seekTo(sec);
}
function seekTo(sec) {
  if (isYT() && yt?.seekTo) yt.seekTo(sec, true);
  else if (isCast()) Cast.seek({ sec }).catch(() => {});
  else if (isNative()) {
    seekingTo = { sec, until: Date.now() + 1500 };
    NativeAudio.seek({ sec }).catch(() => {});
  }
  else if (isPreview()) audio.currentTime = sec;
  set({ time: sec });
}

// The first song from `from` on that should play: hidden songs, songs heard
// recently (Never Repeat) and, offline (or Wi-Fi only on mobile data), songs
// that need the internet are passed over.
function playableFrom(from, announce = true) {
  const s = get();
  const why = new Set();
  for (let i = from; i < s.queue.length; i++) {
    const t = s.queue[i];
    const reason = skipReason(t, s.source) || (needsNetwork(t) ? (offline() ? 'offline' : streamBlock() ? 'data' : null) : null);
    if (!reason) {
      if (why.size && announce) toast(SKIP_NOTES[[...why][0]]);
      return i;
    }
    why.add(reason);
  }
  if (why.size && announce) toast(SKIP_NOTES[[...why][0]]);
  return -1;
}
const SKIP_NOTES = {
  hidden: 'Skipped songs you hid',
  heard: 'Never Repeat: skipped songs you heard recently',
  offline: "You're offline: skipped songs that need the internet",
  data: 'Data Saver: skipped songs that need the internet until you are on Wi-Fi',
};
// The song after `from` that would play next (with Repeat all, from the top).
function nextIndex(from, announce) {
  const i = playableFrom(from, announce);
  if (i >= 0 || get().repeat !== 'all') return i;
  return playableFrom(0, announce);
}

export async function next(auto = false) {
  const s = get();
  if (!s.queue.length || (!auto && taken('next'))) return;
  // Moving on within 30 seconds: Neevora plays less like it.
  const cur = currentTrack();
  if (!auto && cur && s.mode && s.time < 30 && (s.duration || 0) > 45) noteSkip(cur);
  const ahead = playableFrom(s.index + 1);
  if (ahead >= 0) return loadIndex(ahead, ANNOUNCE);
  if (s.repeat === 'all') {
    const first = playableFrom(0);
    if (first >= 0) return loadIndex(first, ANNOUNCE);
  }
  // A queue that keeps itself going (Neevora Flow): more songs, then on.
  const extend = queueHooks.extend[s.source];
  if (extend && !offline()) {
    await extend();
    const more = playableFrom(get().index + 1);
    if (more >= 0) return loadIndex(more, ANNOUNCE);
  }
  // End of the queue: keep the music going with more from the same artist.
  const last = currentTrack();
  if (settings.get().autoplay && last?.artistId && !offline() && (await autoRadio(last))) return;
  if (!auto) return loadIndex(0);
  stopEngines();
  set({ playing: false, loading: false, time: 0 });
}

async function autoRadio(seed) {
  try {
    const { songs } = await api.artist(seed.artistId);
    const have = new Set(get().queue.map((t) => t.id));
    // Ranked for this listener: no hidden or often-skipped songs (nor recent ones with Never Repeat).
    const more = freshForAutoplay(shuffled(songs.filter((t) => !have.has(t.id)))).slice(0, 10);
    if (!more.length) return false;
    const start = get().queue.length;
    set((s) => ({ queue: [...s.queue, ...more], original: s.original ? [...s.original, ...more] : null }));
    toast(`Autoplaying more from ${seed.artist.split(/,|&/)[0].trim()}`);
    loadIndex(start, ANNOUNCE);
    return true;
  } catch {
    return false;
  }
}

export function prev() {
  if (taken('prev')) return;
  const s = get();
  if (s.time > 3 || s.index <= 0) return seekTo(0);
  loadIndex(s.index - 1, ANNOUNCE);
}

export const jumpTo = (index) => taken('song', get().queue[index]) || loadIndex(index);

// Songs the listener adds themself are marked, so Queue Doctor never removes
// them (not even a song added twice on purpose).
// (Returns false when a room took it, or said no: it shows its own message.)
export function addToQueue(track) {
  if (taken('queue', { track })) return false;
  track = { ...track, added: true };
  set((s) => ({
    queue: [...s.queue, track],
    original: s.original ? [...s.original, track] : null,
    index: s.index < 0 ? 0 : s.index,
  }));
}

export function playNext(track) {
  if (taken('queue', { track, next: true })) return false;
  track = { ...track, added: true };
  set((s) => {
    const at = s.index + 1;
    return {
      queue: [...s.queue.slice(0, at), track, ...s.queue.slice(at)],
      original: s.original ? [...s.original, track] : null,
      index: s.index < 0 ? 0 : s.index,
    };
  });
}

export function removeFromQueue(i) {
  const s = get();
  if (i === s.index || taken('remove', s.queue[i])) return;
  set({ queue: s.queue.filter((_, k) => k !== i), index: i < s.index ? s.index - 1 : s.index });
}

export function clearUpNext() {
  if (taken('clear')) return;
  const s = get();
  set({ queue: s.queue.slice(0, s.index + 1), original: null });
}

export function toggleShuffle() {
  if (taken('mode')) return;
  const s = get();
  const cur = s.queue[s.index];
  if (!s.shuffle) {
    const upcoming = shuffled(s.queue.slice(s.index + 1));
    set({ shuffle: true, original: s.queue, queue: [...s.queue.slice(0, s.index + 1), ...upcoming] });
  } else if (s.original) {
    const idx = cur ? s.original.findIndex((t) => t.id === cur.id) : -1;
    set({ shuffle: false, queue: s.original, original: null, index: idx >= 0 ? idx : s.index });
  } else {
    set({ shuffle: false });
  }
}

export function cycleRepeat() {
  if (taken('mode')) return;
  const order = ['off', 'all', 'one'];
  set((s) => ({ repeat: order[(order.indexOf(s.repeat) + 1) % order.length] }));
  clearPreload();
  preloadNext();
}

// "Fade between songs": the volume rises at the start and falls at the end.
// The sleep timer also fades out over its last few seconds.
function fadeFactor() {
  const s = get();
  let f = 1;
  const fade = settings.get().fade || 0;
  if (fade && s.mode && s.duration > fade * 3) {
    // In Android's player a real crossfade does these: the fade-in of a song
    // that crossfaded in, and the fade-out when the next song is lined up.
    const fadeIn = isNative() && crossIn ? 1 : s.time / fade;
    const fadeOut = isNative() && preloaded ? 1 : (s.duration - s.time) / fade;
    f = Math.min(f, Math.max(0.05, fadeIn), Math.max(0, fadeOut));
  }
  if (typeof s.sleepAt === 'number') f = Math.min(f, Math.max(0, (s.sleepAt - Date.now()) / 8000));
  return Math.min(1, f);
}

const volumeNow = () => (get().muted ? 0 : get().volume * fadeFactor());

function applyVolume() {
  const { volume, muted } = get();
  const v = volume * fadeFactor();
  audio.volume = muted ? 0 : v;
  if (isNative() && Math.abs(volumeNow() - nativeVol) > 0.01) {
    nativeVol = volumeNow();
    NativeAudio.setVolume({ volume: nativeVol }).catch(() => {});
  }
  if (yt?.setVolume) {
    yt.setVolume(Math.round(v * 100));
    if (muted) yt.mute();
    else yt.unMute();
  }
}

/* ---------------- Playback speed ---------------- */
function applyRate() {
  const rate = settings.get().speed || 1;
  audio.playbackRate = rate;
  audio.preservesPitch = true;
  if (isNative()) NativeAudio.setRate({ rate }).catch(() => {});
  try {
    if (isYT() && yt?.setPlaybackRate) yt.setPlaybackRate(rate);
  } catch {
    /* player not ready */
  }
}
settings.subscribe(() => {
  applyRate();
  applyVolume();
});

/* ---------------- Sleep timer ---------------- */
// sleepAt: a time (ms) to stop, 'end' (stop after this song), or null.
export function setSleepTimer(minutes) {
  if (minutes === 'end') set({ sleepAt: 'end' });
  else if (!minutes) set({ sleepAt: null });
  else set({ sleepAt: Date.now() + minutes * 60000 });
  // "End of this song": don't line up the next one in Android's player.
  clearPreload();
  if (minutes !== 'end') preloadNext();
  applyVolume();
}
setInterval(() => {
  const { sleepAt, playing } = get();
  if (typeof sleepAt !== 'number') return;
  if (Date.now() >= sleepAt) {
    set({ sleepAt: null });
    if (playing) togglePlay();
    applyVolume();
    toast('Sleep timer: goodnight 🌙');
  } else if (sleepAt - Date.now() < 9000) applyVolume(); // gentle fade out
}, 500);

export function setVolume(v) {
  set({ volume: Math.min(1, Math.max(0, v)), muted: false });
  applyVolume();
}

export function toggleMute() {
  set((s) => ({ muted: !s.muted }));
  applyVolume();
}

/* ---------------- Lock screen / media keys ---------------- */

function setMediaSession(track) {
  if (!('mediaSession' in navigator)) return;
  const info = lockScreenInfo(track);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: info.title,
    artist: info.artist,
    album: info.album,
    artwork: info.artwork || (track.artwork && !track.vault) ? [{ src: info.artwork || track.artwork, sizes: '600x600', type: 'image/jpeg' }] : [],
  });
}

if ('mediaSession' in navigator) {
  const handlers = {
    play: () => !get().playing && togglePlay(),
    pause: () => get().playing && togglePlay(),
    previoustrack: prev,
    nexttrack: () => next(),
    seekto: (d) => seek(d.seekTime),
  };
  for (const [action, fn] of Object.entries(handlers)) {
    try {
      navigator.mediaSession.setActionHandler(action, fn);
    } catch {
      /* unsupported action */
    }
  }
  player.subscribe(() => {
    navigator.mediaSession.playbackState = get().playing ? 'playing' : 'paused';
  });
}
