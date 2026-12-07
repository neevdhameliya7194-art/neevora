<div align="center">

<img src="public/logo-mark.png" alt="Neevora logo" width="140">

# Neevora

**Free music streaming for Android and the web. No subscription, and Neevora shows no ads of its own.**

For listeners who want Spotify-style features (charts, mixes, synced lyrics, a yearly Wrapped) without paying,
and for developers who want to see a complete music app that runs on free plans only.

[![Latest release](https://img.shields.io/github/v/release/neevdhameliya7194-art/neevora?label=release&color=c026d3)](https://github.com/neevdhameliya7194-art/neevora/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e)](LICENSE)
![Platforms](https://img.shields.io/badge/platforms-Android%20%7C%20Web-7c3aed)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-8-119eff?logo=capacitor&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f38020?logo=cloudflare&logoColor=white)

[**Open the website**](https://neevora.neevora.workers.dev) · [**Download for Android**](https://github.com/neevdhameliya7194-art/neevora/releases/latest) · [**Changelog**](CHANGELOG.md)

<img src="docs/screenshots/home-desktop.webp" alt="Neevora's home page on a computer: your week, mood mixes and trending songs" width="900">

</div>

## Highlights

- **Music:** search, regional charts, album and artist pages, radios, and mood mixes in English, Hindi and Gujarati.
- **Neevora Wrapped:** a yearly story of your listening. Guess your minutes and top artist, then see your first song of the year, your biggest day and your listening clock.
- **Stats and a weekly leaderboard:** streaks, minutes per day, badges, and your rank among other listeners.
- **Plays in the background:** songs from Audius and from the phone play with the screen off, with lock-screen, Bluetooth and Android Auto controls.
- **Synced lyrics:** timed lyrics with the right script for each song.
- **Podcasts and talks:** browse and listen in the same app.
- **Your library:** likes, playlists, and playlists shared by link or QR code.
- **Your own songs:** play music files already on your phone, offline.
- **Equalizer:** 7 bands, presets and bass boost.
- **Recommendations on the device:** worked out on the phone from what you play and skip, with no AI service.
- **Free to run:** the backend runs on Cloudflare's free plan.

## Screens

<p align="center">
  <img src="docs/screenshots/phones.webp" alt="Neevora on phones: home, stats, and two Wrapped story pages" width="900">
</p>

<p align="center">
  <img src="docs/screenshots/wrapped.gif" alt="Neevora Wrapped playing through its story pages" width="260">
  &nbsp;&nbsp;
  <img src="docs/screenshots/stats-desktop.webp" alt="The Stats page: streak, minutes per day, top artists and badges" width="620">
</p>

## Install

- **Android:** download `Neevora.apk` from the [latest release](https://github.com/neevdhameliya7194-art/neevora/releases/latest) and open it on your phone. The app tells you when a new version is out.
- **Web, iPhone and iPad:** open [neevora.neevora.workers.dev](https://neevora.neevora.workers.dev). On a phone, use **Add to Home Screen** to install it like an app.

## Run it yourself (one command)

You need [Node.js](https://nodejs.org) 22.9 or newer and git.

```bash
git clone https://github.com/neevdhameliya7194-art/neevora.git && cd neevora && npm install && npm run dev
```

Then open http://localhost:5173. The terminal also shows an address you can open on your phone while it's on the same Wi-Fi.

### Try it

1. Type a mood on Home, like `sad songs`, `garba` or `arijit singh romantic`, and press Enter. Neevora makes a mix for it.
2. Play a few songs for at least 30 seconds each. They count towards your stats.
3. Open **Stats** to see your minutes, streak and top artists, then **Leaderboard** for this week's ranking.
4. Open a song's **Lyrics** tab to follow the words as it plays.

Out of the box, songs play as 30-second previews. For full songs, add a free YouTube key (next section).

## Tech stack

| Part | Built with |
| --- | --- |
| App and website | React 19, Vite |
| Android app | Capacitor 8, Media3 for background playback, Android Auto |
| Backend | Cloudflare Workers, D1 database, KV storage, Durable Objects |
| Music and data | Apple iTunes catalog, Audius, YouTube's official player, LRCLIB lyrics |

## Contributing and license

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Every release is listed in [CHANGELOG.md](CHANGELOG.md).

Neevora's code is under the [MIT license](LICENSE). Neev's own songs and artwork in `media/` are not covered by it (see [media/README.md](media/README.md)).

## Turn on full-length songs

Out of the box, Neevora plays 30-second previews. To play full songs, give it a free YouTube Data API key:

1. Open https://console.cloud.google.com and sign in.
2. Create a project (any name).
3. Go to **APIs & Services → Library**, find **YouTube Data API v3**, and click **Enable**.
4. Go to **APIs & Services → Credentials → Create credentials → API key**.
   - If you restrict the key, restrict it to the YouTube Data API v3 only. Don't add a "website" (HTTP referrer) restriction, because the key is used by the Neevora server, not the browser.
5. Paste the key into the `.env` file: `YOUTUBE_API_KEY=your-key-here`
6. Stop the app (Ctrl+C) and run `npm run dev` again. The pill at the top right changes to **Full songs**.

The free quota covers roughly 100 new songs a day. Each song is looked up once and remembered in `.cache/youtube.json`, so replaying it is free.

## Where the music comes from

| What | Source | Key needed |
| --- | --- | --- |
| Search, artists, albums, artwork | Apple iTunes Search API | No |
| Trending charts | Apple Music charts feed | No |
| 30-second previews | Apple | No |
| Full-length playback | YouTube's official embedded player | Yes (free) |

Neevora doesn't download or store any music. YouTube's terms require its player to stay visible while it plays. That's why the video sits in the Now Playing panel on wide screens and in a small floating window on phones.

### Audius first, YouTube otherwise (automatic)

When a listener plays a song, Neevora picks the source itself; nobody chooses:

1. **Audius**, if the artist uploaded the same song there themself. The match is strict (`core/audius.js`, `match`):
   - Audius has verified the account, and its name is one of the song's artists;
   - the title matches, and so does the version: no remix, live, acoustic, cover, sped-up and so on, unless the catalog song is that version too;
   - the length is within 3 seconds (or 2%);
   - the artist allows apps to stream it in full (not gated, not limited to certain apps).

   Audius songs keep playing with the screen off. In the Android app they play in Android's own media player (Media3, `PlaybackService.java`), with notification, lock-screen and Bluetooth controls.
2. **YouTube's official player** otherwise. It plays only while Neevora is on screen (or in its small picture-in-picture window). In the app, if the queue reaches a YouTube song while Neevora is in the background, it waits and plays when Neevora is opened again.

If an Audius song fails to play, Neevora switches to YouTube for it automatically (once, with no loop) and remembers not to use that Audius version for a day. Answers are remembered on the device (two weeks for a match, three days for "not on Audius"), and the next song in the queue is looked up while the current one plays. Data saver keeps catalog songs to 30-second previews.

The player shows the source as a small badge (**Audius** or **YouTube**), and the Now Playing card says whether the song keeps playing with the screen off. Most chart songs are not uploaded to Audius by their artists, so they play from YouTube.

## Recommendations, moods and focus (all free, worked out on the device)

No AI service and nothing paid: plain word lists and counting (`core/moods.js`, `src/state/recommend.js`, `src/state/signals.js`).

- **Mood commands** in English, Hindi or Gujarati, typed on Home or in Search, or spoken (the phone's own speech recogniser): "sad songs", "udaas gaane bajao", "ગરબા વગાડો", "मुझे खुश गाने सुनाओ", "arijit singh romantic", "study music".
- **Mood mixes** (Happy, Sad, Romantic, Party, Garba & Dandiya, Chill, Workout, Focus, Sleep, Devotional, Old is gold, Road trip) and **regional mixes** (Gujarati, Hindi, Punjabi, Marathi, Tamil, Telugu, Bengali ...). Songs come from Apple's catalog and, for instrumental moods, free songs on Audius. They're ranked by the artists and genres the listener plays and likes, minus what they skip. No artist fills more than 3 of the first 20 songs.
- **Music languages** (Settings → Recommendations): which languages mood mixes use. In India the default is Hindi and English.
- **Never Repeat** (Settings → Recommendations): radios, mixes, charts and autoplay skip songs heard in the last 7, 30 or 90 days. Playlists, albums and liked songs play as they are.
- **Skip unwanted music**: a song's ⋯ menu → *Don't play this song* or *Don't play [artist]*, and genres to skip in Settings. Those songs are skipped and left out of mixes. Moving on within 30 seconds counts as a skip and lowers similar songs.
- **Study & Focus** (Home → Study & Focus, `#/focus`): a Pomodoro timer (25/5, 50/10 or 15/3, with a long break every few rounds). Focus music comes from Audius, so it keeps playing with the screen off. The music pauses for breaks, and a notification says when a round ends.
- **This week and Music DNA** (your profile): minutes per day, compared with last week, a streak, and top artists and songs. Also the languages, genres, moods and eras you play, and how much you explore or repeat.

## Songs on the phone (Android app)

**Library → On this phone** plays the MP3, FLAC, M4A, OGG and WAV files already on the phone. Android asks once for permission to read music. Nothing is copied or uploaded. These songs play offline and with the screen off, in Android's own player, with lock-screen and Bluetooth controls. On the website and computers, *Your songs* (Library) does the same with files you pick.

## Equalizer

Settings → Sound & equalizer has 7 bands, presets and bass boost.
- **In the app:** songs in Android's own player (Audius, songs on the phone, Community) use Android's built-in equalizer and bass boost (`SoundEffects.java`). If a phone has no bass boost, the low bands are raised instead.
- **In the web view:** previews and your songs use Web Audio filters.
- **YouTube:** its player is sealed, so no app can change its sound.

## Shared playlists (QR codes)

A playlist's **Share** button (the people icon) makes a link and a QR code. Friends scan it with their phone camera or open the link, and the playlist appears in their Library.
- Everyone with that link can add and remove songs; the playlist owner can also rename or delete it.
- A link without its key is listen-only.
- Only song details are stored (free D1 tables `splaylists` and `ssongs`, `worker/src/shared.js`); each phone plays the songs from their usual sources. Songs stored on someone's own device can't be shared.
- With the app installed, Android opens these links (`/join/...`) straight in Neevora. The website serves `/.well-known/assetlinks.json` for this.

## Lyrics

Timed lyrics come from LRCLIB (free, no key; `core/lyrics.js`).
- **Finding the song:**
  - Neevora searches by title and first artist, then by title alone, keeping only results that credit one of the song's artists. Film songs are often filed under the singer, not the composer.
  - The length must match, so a remix's or another song's words never show.
- **Right language:**
  - the writing must suit the song: a Hindi film song gets Devanagari or English letters, not Gurmukhi or Urdu script;
  - English translations of Hindi and Punjabi songs are left out;
  - when both exist, you can switch between Devanagari (or another Indian script) and English letters.
- **Remixes, lofi, slowed, unplugged and other re-made versions** show the original song's words, without timing (the version is paced differently), with a note saying so.
- **Traditional songs** (folk, garba, bhajan) with nothing for this singer use another singer's recording of the same title, without timing, and say so.
- **Not found:** if LRCLIB doesn't have the song yet (often brand-new or small releases), the Lyrics tab offers a web search for the words.

## iPad and iPhone

**Free, works today: install the website.** On the iPad, open https://neevora.neevora.workers.dev in **Safari**, tap **Share → Add to Home Screen**. Neevora gets its own icon and opens full screen like an app, and it is always the newest version.
- The website's layout fits every iPad, portrait and landscape: a slimmer sidebar and no album column on narrow iPads, and play buttons always shown on touch screens.
- Settings shows these steps when the website is opened on an iPad or iPhone.
- **What's different from Android:**
  - songs stored on the device, Android's own equalizer, voice commands, picture-in-picture and in-app updates are Android-only;
  - Safari decides whether music keeps playing when the iPad is locked.

**A real iPad app (`.ipa`):** the iOS project is in `ios/` (Capacitor), with background audio, Neevora's icon and launch screen, and Neev's songs bundled. Prepare it with `npm run ios` (any computer).
- **Building:** turning it into an `.ipa` needs Apple's Xcode, which only runs on a Mac. Either:
  - on a Mac: `npx cap open ios`, then Product → Archive; or
  - free, without a Mac: put Neevora in a **private** GitHub repository and run **Actions → "iPad and iPhone app"** (`.github/workflows/ios.yml`). It builds on GitHub's free Mac computers and gives you `Neevora-v1.2.0-ios-unsigned.ipa`.
- **Installing:** an iPad only installs signed apps. With a free Apple ID, Xcode, Sideloadly (works on Windows) or AltStore can sign it for your own iPad. Such an app runs for 7 days, then needs signing again.
- **App Store / TestFlight:** these need Apple's Developer Program (US$99 a year), so they are not part of Neevora's ₹0 setup.
- **Not tested:** the iOS app couldn't be built or tested on this Windows PC. On iPhone and iPad it uses the web player: Audius songs play in the app's web view, which keeps playing in the background, and YouTube songs need the app on screen.

## Visual effects on low-end phones

Settings → Display → **Visual effects**:
- **Auto** (default) picks **Light** on weak devices: 2 GB of memory or less, a lighter phone (3 GB, or 4 cores or fewer), Data Saver, "reduce motion", or a screen that updates slowly when Neevora opens (checked once, remembered for a week). Otherwise it picks **Full**.
- **Light** drops the glass blur, the moving background, 3D tilt, the shine across covers and scroll reveals. Page changes become a quick fade. Every screen and the music work exactly the same (`src/lib/perf.js`, `html.lite` in `src/features.css`).

## Free-tier limits

- **YouTube Data API:** 10,000 units a day; each new song costs about 101 units, about 95 new songs a day. Neevora counts the units in D1 and stops at 9,500 (see `npm run cloud-sheets`). After that, songs without an Audius version play as 30-second previews until midnight Pacific time. Songs already matched cost nothing.
- **Rate limits per device:**

  | Request | Limit |
  | --- | --- |
  | YouTube lookups | 150 an hour |
  | New shared playlists | 10 an hour |
  | Shared-playlist changes | 200 an hour |
  | New profiles | 5 an hour |
  | Feedback | 5 every 10 minutes |

- **Cloudflare free plan:** 100,000 Worker requests a day; D1 5 GB, 5 million reads and 100,000 writes a day; KV 1 GB (Community songs). If a limit is reached, those requests fail until the next day; nothing is ever upgraded to a paid plan.
- **Audius:** free with no key; if it's busy, songs play from YouTube instead.

## Features

- Home: trending songs and albums for your region, recently played, moods and genres
- Search: songs, artists, and albums, with recent searches
- Album and artist pages
- Liked Songs, playlists (create, rename, delete, add and remove songs), and listening history, all saved in your browser
- Player: shuffle, repeat one/all, a queue (play next, add to queue, reorder by jumping), seek, volume, and media keys / lock-screen controls
- When your queue runs out, it keeps playing more from the same artist
- Region setting (India by default) for charts and catalog
- Installable as an app (PWA) from the production build

## Viewer profiles and the data sheet

On their first visit, each viewer is asked for their name and age. Neevora then builds them a profile (top-right avatar, or "Your profile" in the sidebar) with their listening history, top artists and songs, and stats. A song counts once it's been listened to for 30 seconds.

Everything is saved in the `data` folder on the computer running Neevora:

| File | What's in it |
| --- | --- |
| `data/viewers.csv` | One row per viewer: name, age, joined, last seen, songs played, minutes listened, favourite artist |
| `data/plays.csv` | One row per song played: when, by whom, song, artist, album, seconds listened |
| `data/feedback.csv` | Feedback viewers send from Settings → Feedback: date, star rating, type, message, name, age |
| `data/viewers.json` | The same data in the form Neevora reads (don't edit while Neevora is running) |

The CSV files open in Excel or Google Sheets and update as people listen. Viewers can edit or delete their own profile; deleting removes their rows. The `data` folder holds personal information, so it is kept out of git and you shouldn't share it.

## Permanent website (PC switched off)

**https://neevora.neevora.workers.dev**: always on, free, and works with this PC switched off. It runs the same code as the Android app: the catalog, lyrics and photos are fetched in the browser through the cloud helper, and profiles, plays, feedback, full YouTube songs and Community use the cloud helper (one viewer sheet for the app and the website: `npm run cloud-sheets`).

`npm run release` updates the website together with the app. To update only the website: `npm run site:deploy`.

## Share Neevora from this PC (temporary link)

```bash
npm run share
```

This builds Neevora, runs it on this computer and opens a free Cloudflare tunnel. It prints a public `https://….trycloudflare.com` link (also saved in `share-link.txt`) that anyone can open. The link works while that window is open and the computer is on; it changes each time you run the command. Press Ctrl+C to stop sharing. Needs `cloudflared` (`winget install --id Cloudflare.cloudflared`).

Run only one Neevora at a time (`npm run share` or `npm run dev`): both write to the same `data` sheets.

All viewers share your YouTube key's daily quota (about 100 new full songs a day in total; songs already played don't count). If many people use Neevora, ask Google for more quota in the Google Cloud console.

## Add your own songs (Neevora Originals)

```bash
npm run add-song -- "C:\path\to\song.mp3"
npm run add-song -- "C:\path\to\song.mp3" --title "Song name" --artist "Neev Dhameliya" --genre "Hindi Pop"
```

The song is copied into `media/originals`, with its length, cover art and lyrics taken from the file (needs ffmpeg).

To make the lyrics follow along as the song plays, time them (free, on this PC):

```bash
pip install faster-whisper
npm run time-lyrics
```

Whisper (open source) listens to each song that has lyrics but no timing yet, notes when every word is sung, and gives each lyric line the time of its first word. The result is saved as `lrc` in `media/originals/catalog.json`. It uses the graphics card if there is one. `npm run time-lyrics -- --all` times every song again. It appears on Home under **Neevora Originals**, in search, and on the artist's page, and plays in full. Restart Neevora after adding songs.

## Listeners' own songs and Community libraries

- **Your songs** (Library tab → *Add songs*): listeners pick song files on their phone or computer. The files stay on that device (in the browser's storage) and play in Neevora's own player, so they keep going in the background and with the screen locked.
- **Publish** (Library → *Publish*, or Community → *Publish your songs*): the listener picks at least one of their songs, names the library, sets their artist name, an optional description, genre and cover, and confirms the songs are their own. The library then appears in the **Community** tab for everyone.
- The publisher can later **edit** the name, artist name, description, genre and cover, **add songs**, **rename**, **reorder** or **remove** songs, or delete the library. Removing the last song warns first, because it deletes the library.
- Listeners can **report** a library. To see everything published and every report: `npm run cloud-sheets` (downloads `community.csv` and `reports.csv` too). To take a library down: `DELETE /community/libraries/<id>` on the cloud helper with your admin token.
- Storage is the free Cloudflare KV plan (1 GB in total). Limits: 20 MB per song, 50 songs per library, 10 libraries and 150 MB per listener. The cloud code is in `worker/src/community.js`.

## Production build

```bash
npm run build
npm start
```

This serves the built app on http://localhost:8080 (set `PORT` in `.env` to change it). To use Neevora away from home, deploy the folder to a Node host such as Railway, Render or a VPS, and set `YOUTUBE_API_KEY` there. Installing to a phone's home screen needs HTTPS, which those hosts provide.

## Project layout

```
server/        Node server: /api routes (Apple catalog + YouTube lookup) and static files
src/state/     player engine, library (likes/playlists), settings, UI state
src/pages/     Home, Search, Album, Artist, Library/Liked/Playlist, Settings
src/components player bar, now-playing panel, track lists, cards, menus
public/        icons, web app manifest, service worker
```

## Android app (APK)

Neevora v1 for Android (`android/`, app ID `com.neevora.music`) works **without this PC**.

- **On the phone:** the screens, Neev's own songs (inside the APK, they play
  offline), charts, search, albums, artists and radios (Apple's public catalog),
  artist photos (Deezer and Wikipedia), lyrics (LRCLIB), and the viewer's
  profile, history, stats and mixes.
- **In a free cloud helper** (`worker/`, a Cloudflare Worker with a free D1 database):
  - full-song YouTube matching and YouTube playlists, so the YouTube key never goes in the app;
  - the owner's viewer, plays and feedback sheets.
- **Shared code** (`core/`) is used by the PC server, the app and the cloud helper.

Build and deploy:

1. One-time setup on this PC (already done here): JDK 21 in `%USERPROFILE%\Android\jdk21`
   and the Android SDK in `%USERPROFILE%\Android\Sdk`.
2. Cloud helper (free; once):
   ```
   cd worker
   npx wrangler login
   cd ..
   npm run cloud:deploy
   ```
   This writes its address into `neevora-app.json`.
3. Build the app: `npm run apk` → `apk/Neevora-vX.apk` (or `npm run apk -- --debug` for a test build, `apk/Neevora-vX-debug.apk`).
4. Download the app's sheets: `npm run cloud-sheets` → `data/app-viewers.csv`, `app-plays.csv`, `app-feedback.csv`.

To test app mode in a desktop browser, run `npm run dev`, then run
`localStorage.setItem('neevora.appMode','1')` in the browser console and reload.
The version shown next to the Neevora name comes from `package.json`.
Android icons and splash are made from the finished icon by `npm run android-icons`.

### Releasing updates

```
npm run release -- "What's new in this version"
```

This bumps the version, builds the APK, and publishes it together with
`version.json` and `changelog.json` on the cloud helper. Then:

- **Phones:**
  - the app shows a swipeable "Update available" banner with the notes;
  - Android posts a notification with what's new, even when Neevora is closed (checked every 6 hours);
  - after updating, a "What's new" card appears.
- **Website:** open tabs show a swipeable "Neevora has been updated" banner. A browser notification
  also appears if the viewer turned on Settings → Update notifications.
- **Settings:** lists the recent releases under "What's new".
