import { createStore, load, save } from '../lib/store.js';

export const COUNTRIES = [
  ['in', 'India'],
  ['us', 'United States'],
  ['gb', 'United Kingdom'],
  ['ca', 'Canada'],
  ['au', 'Australia'],
  ['ae', 'United Arab Emirates'],
  ['pk', 'Pakistan'],
  ['np', 'Nepal'],
  ['lk', 'Sri Lanka'],
  ['sg', 'Singapore'],
  ['jp', 'Japan'],
  ['kr', 'South Korea'],
  ['br', 'Brazil'],
  ['mx', 'Mexico'],
  ['de', 'Germany'],
  ['fr', 'France'],
  ['es', 'Spain'],
  ['za', 'South Africa'],
  ['ng', 'Nigeria'],
];

export const countryName = (code) => COUNTRIES.find((c) => c[0] === code)?.[1] || code.toUpperCase();

// Default size: 100% on computers and tablets, 90% on phones.
const IS_PHONE = !matchMedia('(min-width: 768px)').matches;
export const DEFAULT_ZOOM = IS_PHONE ? 0.9 : 1;

const SETTINGS_KEY = 'neevora.settings';
const SETTINGS_VERSION = 5; // 2: default zoom 80%; 3: phones default to 90%; 4: computers default to 100%; 5: graphics default High
let savedSettingsVersion = null;
try {
  savedSettingsVersion = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null')?.v ?? null;
} catch {
  savedSettingsVersion = null;
}
const initialSettings = load(SETTINGS_KEY, {
  country: 'in',
  autoplay: true, // keep playing similar music when the queue ends
  dataSaver: false, // previews only: no YouTube streaming
  compact: false, // smaller rows in the library and lists
  npOnPlay: true, // show the now-playing panel when a song is picked
  songPopup: true, // pop-up card when the song changes
  animations: true,
  zoom: DEFAULT_ZOOM,
  speed: 1, // playback speed
  fade: 0, // seconds of fade in/out between songs
  noExplicit: false, // skip songs marked explicit
  videoPref: 'art', // YouTube matches: 'art' (cover-art uploads) or 'video' (music videos)
  accent: 'violet',
  lyricsSize: 'm',
  spin: true, // spinning record in the player
  langs: [], // music languages for recommendations ([] = from the region: Hindi + English in India)
  neverRepeat: false, // radios, mixes and autoplay skip songs heard recently
  neverRepeatDays: 30,
  effects: 'full', // graphics: 'full' (High, the default), 'lite' (Low) or 'auto' (Low on weak devices; see lib/perf.js)
  // Neevora 2.0
  discovery: 40, // Discovery Dial: 0 familiar … 100 adventurous
  flowTime: true, // Flow follows the time of day (the moods below)
  flowSlots: { morning: 'energetic', afternoon: 'focus', evening: 'chill', night: 'sleep' },
  gapless: true, // Android: line up the next song (gapless / crossfade)
  doctorAuto: true, // Queue Doctor tidies queues Neevora makes
  doctorRemixes: false, // …and also removes remixes / live versions
  wifiOnly: false, // stream only on Wi-Fi (songs on the phone still play)
  mobileWarn: true, // say so the first time music streams on mobile data
  dataBudgetMB: 0, // monthly mobile-data budget for Neevora (0 = none)
  liteData: false, // smaller pictures, shorter lists, no look-ahead requests
  privateSession: false, // private listening: nothing recorded
  vaultHideLock: true, // vault songs show "Private listening" on the lock screen
  sync: true, // Neevora Anywhere (signed-in listeners)
});
// Older saves move to the new default size once; a size someone picked themselves is kept.
if (savedSettingsVersion === null || savedSettingsVersion < 2) initialSettings.zoom = DEFAULT_ZOOM;
else if (savedSettingsVersion === 2 && IS_PHONE && initialSettings.zoom === 1) initialSettings.zoom = DEFAULT_ZOOM; // phones were on the old 100% default
if (savedSettingsVersion !== null && savedSettingsVersion < 4 && !IS_PHONE && initialSettings.zoom === 0.8) initialSettings.zoom = DEFAULT_ZOOM; // computers were on the old 80% default
// Graphics now start on High: earlier saves that were on the old Auto default move to High once.
if (savedSettingsVersion !== null && savedSettingsVersion < 5 && initialSettings.effects === 'auto') initialSettings.effects = 'full';
initialSettings.v = SETTINGS_VERSION;

export const settings = createStore(initialSettings);
settings.subscribe(() => save(SETTINGS_KEY, settings.get()));
save(SETTINGS_KEY, settings.get());

export const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.5];

export const SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5];
export const FADES = [0, 2, 4, 6, 8]; // crossfade seconds (custom: up to 12)

// Accent colours: Neevora (from the app icon) plus a few others.
export const ACCENTS = {
  violet: { name: 'Neevora', colors: ['#8a3ffc', '#ad3ef0', '#d935c6', '#ff4fbf'], text: '#e7a6ff', glow: 'rgba(173, 62, 240, 0.55)' },
  pink: { name: 'Pink', colors: ['#db2777', '#ec4899', '#f472b6', '#ff9ccc'], text: '#ff9ccc', glow: 'rgba(236, 72, 153, 0.5)' },
  blue: { name: 'Ocean', colors: ['#1d4ed8', '#2563eb', '#0891b2', '#22d3ee'], text: '#8fc5ff', glow: 'rgba(37, 99, 235, 0.5)' },
  teal: { name: 'Mint', colors: ['#0f766e', '#0d9488', '#14b8a6', '#5eead4'], text: '#7ff0dd', glow: 'rgba(20, 184, 166, 0.45)' },
  green: { name: 'Lime', colors: ['#15803d', '#16a34a', '#65a30d', '#a3e635'], text: '#a7f3a0', glow: 'rgba(22, 163, 74, 0.45)' },
  orange: { name: 'Sunset', colors: ['#c2410c', '#ea580c', '#f59e0b', '#fcd34d'], text: '#ffc07a', glow: 'rgba(234, 88, 12, 0.5)' },
  red: { name: 'Ruby', colors: ['#9f1239', '#be123c', '#e11d48', '#fb7185'], text: '#ff9cad', glow: 'rgba(225, 29, 72, 0.5)' },
};

// Apply display preferences to the whole page.
function applyDisplay() {
  const s = settings.get();
  const root = document.documentElement;
  root.style.zoom = s.zoom === 1 ? '' : String(s.zoom);
  root.style.setProperty('--z', String(s.zoom || 1)); // lets the video keep its minimum size
  root.classList.toggle('no-motion', !s.animations);
  root.classList.toggle('no-spin', s.spin === false);
  root.dataset.lyrics = s.lyricsSize || 'm';
  const a = ACCENTS[s.accent] || ACCENTS.violet;
  root.style.setProperty('--grad', `linear-gradient(135deg, ${a.colors[0]} 0%, ${a.colors[1]} 40%, ${a.colors[2]} 72%, ${a.colors[3]} 100%)`);
  root.style.setProperty('--accent', a.text);
  root.style.setProperty('--accent-text', a.text);
  root.style.setProperty('--accent-glow', a.glow);
  root.classList.toggle('compact', s.compact);
}
applyDisplay();
settings.subscribe(applyDisplay);

export const zoom = () => settings.get().zoom || 1;

// Server capabilities (is a YouTube key configured?)
export const config = createStore({ loaded: false, youtube: false });

// Old saves: forget the speed check from an earlier version.
try {
  localStorage.removeItem('neevora.slow');
} catch {
  /* private mode */
}
