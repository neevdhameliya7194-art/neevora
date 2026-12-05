// A snapshot of the home page (charts, artist radios, free music) packed into
// the app, so Neevora shows them instantly on its very first open, before the
// phone has fetched anything. The app refreshes them in the background.
//   node scripts/make-seed.mjs   (run by npm run apk)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createArtists } from '../core/artists.js';
import { createCatalog } from '../core/catalog.js';
import { createAudius } from '../core/audius.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'src', 'app', 'seed.json');
const mem = new Map();
const cache = { get: (k) => mem.get(k), set: (k, v) => mem.set(k, v) };
const { artistInfo } = createArtists({ fetch, cache });
const catalog = createCatalog({ fetch, artistInfo });
const audius = createAudius({ fetch });

// The last snapshot is kept for anything that can't be fetched right now
// (a music service having a bad moment shouldn't leave the app empty).
let previous = {};
try {
  previous = JSON.parse(fs.readFileSync(out, 'utf8'));
} catch {
  previous = {};
}
const seed = { t: Date.now(), charts: {}, radios: {}, audius: {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tries = async (label, fn, old) => {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      if (attempt === 3) {
        console.warn(`  (seed: ${label}: ${e.message}${old ? ', keeping the last snapshot' : ''})`);
        return old ?? null;
      }
    }
    await sleep(1500 * attempt);
  }
  return old ?? null;
};
const country = 'in';
seed.charts[country] = await tries('charts', () => catalog.charts(country), previous.charts?.[country]);
seed.radios[country] = await tries('radios', () => catalog.popularRadios(country), previous.radios?.[country]);
seed.audius.All = await tries('free music', () => audius.trending('All'), previous.audius?.All);
fs.writeFileSync(out, JSON.stringify(seed));
console.log(`  ✓ Home snapshot: ${seed.charts[country]?.songs?.length || 0} chart songs, ${seed.radios[country]?.length || 0} radios, ${seed.audius.All?.length || 0} free songs`);
