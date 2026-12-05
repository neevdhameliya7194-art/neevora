// The Android app's own media player (android/.../AudioPlugin.java, built on
// Android's Media3). Songs that may play in the background (Audius, Community,
// songs stored on the phone) play here, with lock-screen, notification and
// Bluetooth controls, and keep going with the screen off.
//   play({ id, url, title, artist, album, artwork, volume, rate })
//   pause() resume() stop() seek({ sec }) setVolume({ volume }) setRate({ rate })
//   setEq({ gains: [7 dB values], bass }) eqInfo()   Android's equalizer and bass boost
//   showNotice({ title, text })                      a notification (Focus mode)
//   preloadNext({ id, url, title, artist, album, artwork })  the song that comes next
//       (same url rules as play), prepared now so it starts instantly; clearNext() forgets
//       it, and every play() forgets it too.
//   setTransition({ crossfade }) -> { crossfade }    seconds 0..12 (default 0 = gapless).
//       0: the next song follows with no gap. >0: the two songs overlap and cross-fade
//       (only when the song is longer than crossfade*2+5 s, else gapless). Pause or seek
//       during a fade ends it. setVolume during a fade sets where the new song is heading.
//   setLeveling({ on }) -> { supported, on }         smart volume balance (Android 9+)
//   network() -> { connected, wifi, cellular, metered, type: 'wifi'|'cellular'|'ethernet'|'other'|'none' }
//   usage() -> { month: 'YYYY-MM', wifi, mobile, previous: { month, wifi, mobile } }
//       bytes this player actually downloaded (mobile = anything not Wi-Fi)
//   resetUsage() -> same as usage(), with this month cleared
//   scheduleReminder({ id, at, title, text }) -> { scheduled: true }   a Music Time Capsule
//       notification at `at` (epoch ms), even with the app closed; same id replaces it.
//       Tapping it opens the app (intent extra neevora_open = '#/capsules').
//   cancelReminder({ id }) -> { scheduled: false }
//   setLibrary({ sections: [{ id, title, items: [{ id, url, title, artist, album, artwork }] }],
//               podcasts: [{ id, title, author, artwork, feed }] })
//       what Android Auto (and the alarm) may play without this page: see nativeSongs.js
// Messages: 'state' { id, playing, loading, time, duration, ended },
//           'error' { id, message, code, network }  code = Media3 error code;
//               network = true when it's the connection's fault (worth a retry when back online)
//           'remote' { action: 'next' | 'prev' }
//           'advanced' { id }  the player moved on to the preloaded song by itself; no
//               'ended' is sent for the previous song, and 'state' now carries this id
//           'network' { ...same as network() }  when the connection changes
// Rejection codes are in err.code.
//
// Also here: the other small Android plugins.
//   LocalMusic (LocalMusicPlugin.java): status() request() scan() -> { songs }
//   Voice (VoicePlugin.java): available() listen({ lang: 'en-IN'|'hi-IN'|'gu-IN' }) -> { text }
//   Vault (VaultPlugin.java): the Private Listening Vault's lock (Android Keystore key that
//     works for 60 s after the phone's own unlock; no password stored anywhere)
//     status() -> { secure, biometric, hasKey }
//     unlock({ title?, subtitle? }) -> { ok: true }   rejects 'no_lock' | 'cancelled' | 'failed'
//     encrypt({ text }) -> { data }   decrypt({ data }) -> { text }
//         reject 'locked' (unlock again first) | 'invalidated' (key lost: reset()) | 'failed'
//     reset() -> { ok: true }         deletes the key (old vault data can't be read again)
//     secure({ on }) -> { on }        blocks screenshots and the recent-apps preview
//   Translate (TranslatePlugin.java): on-device ML Kit, free
//     identify({ text }) -> { lang (BCP-47 or 'und'), confidence, all: [{ lang, confidence }] }
//     translate({ text, from, to, wifiOnly }) -> { text }   from '' or 'auto' = detect;
//         reject 'unsupported' (e.g. 'pa') | 'needs_wifi' (model missing, not on Wi-Fi) | 'failed'
//     models() -> { langs: [codes] }   deleteModel({ lang }) -> { ok: true }
import { registerPlugin } from '@capacitor/core';
import { IS_ANDROID } from './server.js';

// Android only: on iPhone and iPad, songs play in the web view (which keeps
// playing in the background there) and these parts don't exist.
export const NativeAudio = IS_ANDROID ? registerPlugin('NeevoraAudio') : null;
export const LocalMusic = IS_ANDROID ? registerPlugin('NeevoraLocal') : null;
export const Voice = IS_ANDROID ? registerPlugin('NeevoraVoice') : null;
export const Vault = IS_ANDROID ? registerPlugin('NeevoraVault') : null;
export const Translate = IS_ANDROID ? registerPlugin('NeevoraTranslate') : null;
