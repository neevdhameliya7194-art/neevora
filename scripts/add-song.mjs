// Adds one of your own songs to Neevora.
//
//   npm run add-song -- "C:\path\to\song.mp3"
//   npm run add-song -- "C:\path\to\song.mp3" --title "My Song" --artist "Neev Dhameliya"
//
// Copies the file into media/originals, takes its length, cover art and
// lyrics from the file itself (needs ffmpeg/ffprobe), and lists it in
// media/originals/catalog.json. Restart Neevora afterwards.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'media', 'originals');
const catalogFile = path.join(dir, 'catalog.json');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args.splice(i, 2)[1] : null;
};
const titleArg = flag('title');
const artistArg = flag('artist') || 'Neev Dhameliya';
const genreArg = flag('genre') || 'Hindi Pop';
const file = args[0];
if (!file || !fs.existsSync(file)) {
  console.error('Usage: npm run add-song -- "path\\to\\song.mp3" [--title "Title"] [--artist "Name"] [--genre "Genre"]');
  process.exit(1);
}

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:format_tags', '-of', 'json', file], { encoding: 'utf8' }));
const tags = Object.fromEntries(Object.entries(probe.format.tags || {}).map(([k, v]) => [k.toLowerCase(), v]));
const fromName = path.basename(file, path.extname(file));
const title = titleArg || tags.title || fromName;
// Title Case for all-lowercase titles: "raat ke kone mein" -> "Raat Ke Kone Mein"
const niceTitle = title === title.toLowerCase() ? title.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : title;
const slug = niceTitle
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

// Lyrics written into the file: keep the words, drop notes and section labels.
const rawLyrics = tags['lyrics-eng'] || tags.lyrics || tags.unsyncedlyrics || '';
const lyrics = rawLyrics
  .split(/\r?\n/)
  .map((l) => (/^\s*\[.*\]\s*$/.test(l) ? '' : l)) // [Verse 1], [Chorus – Strong Hook] -> a gap between verses
  .filter((l) => !/^\s*👉/u.test(l)) // production notes
  .map((l) => l.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trimEnd())
  .join('\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

fs.mkdirSync(dir, { recursive: true });
fs.copyFileSync(file, path.join(dir, `${slug}.mp3`));
let artwork = null;
try {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-an', '-frames:v', '1', path.join(dir, `${slug}-cover.jpg`)]);
  artwork = `/media/originals/${slug}-cover.jpg`;
} catch {
  console.warn('No cover art in the file: Neevora will use its logo instead.');
}

const catalog = fs.existsSync(catalogFile) ? JSON.parse(fs.readFileSync(catalogFile, 'utf8')) : { songs: [] };
const song = {
  id: `own:${slug}`,
  title: niceTitle,
  artist: artistArg,
  genre: genreArg,
  year: new Date().getFullYear().toString(),
  duration: Math.round(Number(probe.format.duration) * 1000),
  file: `/media/originals/${slug}.mp3`,
  artwork,
  lyrics: lyrics || null,
  added: new Date().toISOString(),
};
catalog.songs = catalog.songs.filter((s) => s.id !== song.id).concat(song);
fs.writeFileSync(catalogFile, JSON.stringify(catalog, null, 2));
console.log(`Added "${song.title}" by ${song.artist} (${Math.floor(song.duration / 60000)}:${String(Math.round((song.duration % 60000) / 1000)).padStart(2, '0')}). Restart Neevora to see it.`);
