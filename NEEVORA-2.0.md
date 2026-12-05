# Neevora 2.0: delivery report

Built on 14 November 2026 on top of v1.3.2. A backup of the v1.3.2 sources and APK is in `backups/pre-2.0-20261114-1540/`.

**Status:** published as v1.3.3 on 14 November 2026 (APK update, website and cloud sync).

## A. The 15 features

| # | Feature | Status | Tested how | Offline | Screen-off playback | Limits |
|---|---|---|---|---|---|---|
| 1 | Neevora Flow | Complete and tested | Browser: cold start and with listening history; queue keeps topping itself up | Familiar part yes (songs stored on the phone); new picks need internet | Yes for Audius/Community/phone songs; YouTube songs wait for the screen | Cold start leans on the region's charts and mood searches |
| 2 | Discovery Dial | Complete and tested | Measured share of new songs in a 30-song Flow: 0→7%, 20→23%, 50→47%, 80→73%, 100→90% | Yes (setting) | n/a | "New" means not liked and not heard on this device |
| 3 | Music Journeys | Complete and tested | 5 journeys built at 20–90 min; each within about 2 min of the target; progress and resume | Needs internet to build | Same as Flow | Energy is estimated from genre and mood words (no audio analysis) |
| 4 | Music Passport | Removed after v1.3.3 at the owner's request | — | — | — | — |
| 5 | Memory Lane | Complete and tested | Browser with a test history: all six lists correct | Yes | Same as the songs | Starts empty for new listeners; history before 2.0 seeds from the newest 200 saved plays |
| 6 | Smart Queue Doctor | Complete and tested | Duplicates, other versions, unplayable, hidden, Never Repeat removed; hand-added songs kept; undo works; own playlists keep versions | Yes | n/a | Only the play queue changes, never saved playlists |
| 7 | Seamless Audio Engine | Implemented; see device results in E | Gapless and true crossfade in Android's player (two Media3 players) | Yes for phone songs | Yes | No crossfade for YouTube (its player can't be mixed); web page uses fade in/out instead |
| 8 | Smart Volume Balance | Implemented; see device results in E | Off by default. Android: DynamicsProcessing compressor + limiter (Android 9+); web: Web Audio compressor + limiter | Yes | Yes | Real-time levelling, not per-song loudness measurement; never touches YouTube |
| 9 | Network Rescue | Implemented; see device results in E | Retries after 2, 4, 8, 16, 30 s or when the connection returns; resumes from the same spot; then stops | n/a | Yes (Audius/Community in Android's player) | YouTube: resumes when back online and on screen, no background recovery |
| 10 | Data Saver Guardian | Complete and tested (browser); measured use needs the phone | Wi-Fi only, mobile warning, monthly budget (warn 80%, stop at 100%), lighter browsing, previews only | Yes | n/a | Measured bytes only for Android's player; YouTube/previews are estimates from listening time; Wi-Fi only can't be enforced in browsers that don't report the connection |
| 11 | Explain My Music | Complete and tested | Reasons come from the actual scoring signals; More/Less like this, don't recommend song/artist, save, all feed the ranking | Yes | n/a | Only songs Neevora picked carry reasons |
| 12 | Music Time Capsule | Complete and tested (browser); reminder needs the phone | Create, validate, lock, open early, rename, change date, export, delete, persists after restart | Yes | n/a | Songs saved as details; availability years later isn't guaranteed |
| 13 | Lyrics Meaning | Implemented; translation needs the phone | Language detection right for English, Hindi, Gujarati, Marathi, Punjabi, Tamil, Telugu, Hinglish; themes show the words that matched | Themes yes; translation after the first language-pack download | n/a | Free on-device ML Kit translation has no Punjabi; romanised Hindi isn't translated; themes are word lists, not interpretation |
| 14 | Private Listening Vault | Website: complete and tested. Android: implemented, see E | Encrypted at rest (no readable text stored), wrong passphrase refused, vault songs never recorded | Yes | Yes | Android: fingerprint/face/screen lock via Keystore. Website: passphrase (can't be recovered if forgotten) |
| 15 | Neevora Anywhere | Implemented and tested against a local copy of the cloud; needs publishing | 6 server tests (sign-in check, accounts kept apart, conflict handling, limits, export, delete) + merge tests | Local-first: works offline, syncs later | n/a | Needs the Worker deployed and two real signed-in devices for the final check |

## B. How it works

- **Choosing where a song plays (unchanged):** the artist's own Audius upload first (strict match: verified artist, same title and version, length within 2%), otherwise YouTube's official embedded player. Never both, never a different recording.
- **Playback:** the queue lives in the app. Audius, Community and phone songs play in Android's Media3 player (background, lock screen, notification, Bluetooth). The next song is now handed to Android early, so it starts with no gap, or crossfades in, even with the screen off. YouTube stays a foreground video, as before.
- **Recommendations:** one on-device engine (`src/state/flow.js`, `familiar.js`, `recommend.js`). Each song gets a score from real signals (likes, plays, favourite artists and genres, skips, hidden songs, More/Less like this, time-of-day mood, languages, recent discoveries, Never Repeat). Each signal that counted becomes a "Why this song?" reason. The Discovery Dial sets the share of new songs and leans every ranking.
- **Storage on the device:** listening history (bounded to 1,500 songs), Flow, journeys, capsules, data use, the encrypted vault. Settings → Privacy can switch on private listening or delete the history.
- **Cloud (Cloudflare Worker, free):** new `/sync` routes and one D1 table `sync`. Each request carries the Firebase sign-in token, checked with Google's keys; rows are keyed by the account. Conflicts use version numbers: a save based on an old version is refused with the newer copy, the app merges item by item and saves again.
- **Security:** vault contents are AES-256-GCM encrypted. On Android the key is wrapped by an Android Keystore key that needs fingerprint, face or screen lock; on the website by a passphrase key (PBKDF2, 310,000 rounds). The vault screen blocks screenshots on Android. No secrets are in the APK.

## C. Cost (₹0)

| Service | Free limit | Billing on? | Risk | If it runs out |
|---|---|---|---|---|
| Cloudflare Workers | 100,000 requests/day | No | Low | Requests fail until the next day; the app keeps working on the device |
| Cloudflare D1 | 5 M rows read/day, 100,000 rows written/day, 5 GB | No | Low: sync saves at most every 15 s while changes happen | Sync pauses; nothing on the device is lost |
| YouTube Data API | 10,000 units/day (Neevora stops at 9,500) | No | Medium with many listeners | Previews play until the next day (unchanged) |
| Audius API | Free, no key | n/a | Low | Songs fall back to YouTube |
| Firebase Authentication (Spark) | Free for Google and email sign-in | No | Low | — |
| Google ML Kit (on-device) | Free, runs on the phone | n/a | None; language packs (~30 MB each) download once | — |

## D. APK

- **Install this one:** `apk/Neevora-v1.3.3.apk` (32 MB, signed release build, ARM phones). Same signing key as before (SHA-256 2D:EC:8E:C1…), so it installs over v1.3.2 and keeps your data.
- Debug build for testing: none (the 2.0.0 test builds were removed: their higher version number would block updates).
- Version 1.3.3 (version code 10303), Android 7.0 or newer (minSdk 24), target Android 16.
- Install: copy it to the phone, open it, allow "Install unknown apps" for your file manager if asked, then Install.
- Not a Play Store release. The APK grew from 19 MB to 32 MB because of Google's free on-device translator (Lyrics Meaning).
- New permissions: network state (Wi-Fi vs mobile data), biometric/fingerprint (vault unlock), and start-up after reboot (the capsule reminder scheduler, from Android's WorkManager).

## E. Verification

On the computer (browser):
- Flow for a new listener and with a listening history; "Why this song?" and "More like this" change the stored preferences.
- Discovery Dial share of new songs: 0→7%, 20→23%, 50→47%, 80→73%, 100→90%.
- Journeys: 20→22, 30→32, 45→47, 60→61, 90→92 minutes.
- Memory Lane lists, Queue Doctor (auto tidy, manual fix, undo, own playlists untouched), Time Capsule (validation, open early, survives restart), web vault (no readable data stored, wrong passphrase refused), language detection for 8 samples, themes.
- Sync: 6 server tests with real signed tokens and an in-memory database; merge tests.
- Website and app builds compile.

On the test emulator (Android 16), with the PC server switched off:
- Version 2.0.0 installs over 1.3.0 keeping data; release APK installs and runs.
- Audius song plays in Android's media player (notification/lock screen session active).
- Gapless: Android moved to the next song by itself; the app followed.
- Crossfade 6 s: the next song took over before the end (the overlap itself should be judged by ear).
- Network Rescue: internet off → "Trying again in 2, 4, 8, 16 seconds"; back on → resumed in 3 s at the same spot (2:10).
- Wi-Fi only: switching to mobile data paused the song with a clear note.
- Measured data: 17.8 MB this month (4.0 MB mobile, 13.8 MB Wi-Fi).
- Translator: Hindi and English identified (93% / 99.9%); Hindi→English translated on the device; Punjabi correctly reported as unsupported.
- Vault: refuses to encrypt without an unlock; the emulator has no screen lock, so the unlock itself wasn't tried.

Still needs a real phone or real account:
- Google sign-in on Android (needs the SHA-1/SHA-256 fingerprints in Firebase, unchanged from before)
- Neevora Anywhere between two real signed-in devices (after publishing the Worker)
- Fingerprint/face unlock for the vault on a phone with a screen lock
- Bluetooth headphone buttons and a real phone call interrupting playback
- Capsule reminder notification on the opening day
