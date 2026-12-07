// Publishes a new version of the Neevora Android app. Phones with Neevora
// see "Update available" and can download and install it inside the app.
//
//   npm run release -- "What's new in this version"          (1.0.0 -> 1.0.1)
//   npm run release -- --minor "Big new feature"             (1.0.1 -> 1.1.0)
//   npm run release -- --major "Neevora 2"                   (1.1.0 -> 2.0.0)
//   npm run release -- --same "Publish the current version"  (no version change)
//
// It bumps the version in package.json, builds the APK (npm run apk),
// uploads it with a version file to the free cloud helper, and deploys.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeChangelog } from './changelog-md.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const notes = args.filter((a) => !a.startsWith('--')).join(' ').trim() || 'Improvements and fixes.';

const pkgFile = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
let [major, minor, patch] = pkg.version.split('.').map(Number);
if (!flag('--same')) {
  if (flag('--major')) [major, minor, patch] = [major + 1, 0, 0];
  else if (flag('--minor')) [minor, patch] = [minor + 1, 0];
  else patch += 1;
}
if (minor > 99 || patch > 99) {
  console.error('Version parts must stay under 100.');
  process.exit(1);
}
const version = `${major}.${minor}.${patch}`;
const code = major * 10000 + minor * 100 + patch;
const label = 'v' + version.replace(/(\.0)+$/, '');
const old = pkg.version;
pkg.version = version;
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
console.log(`\n  Releasing Neevora ${label} (${old} -> ${version})\n  Notes: ${notes}\n`);

const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit' });
try {
  run('node scripts/build-apk.mjs');
} catch {
  pkg.version = old;
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
  console.error('\n  Build failed: version put back to ' + old);
  process.exit(1);
}

// Put the APK and its version file where the cloud helper serves them.
const apk = path.join(root, 'apk', `Neevora-${label}.apk`);
const pub = path.join(root, 'worker', 'public', 'app');
fs.mkdirSync(pub, { recursive: true });
// Cloudflare's free plan serves files up to 25 MB: a bigger APK goes up in
// parts, which the Worker joins into one download (worker/src/apk.js).
for (const f of fs.readdirSync(pub)) if (/^Neevora\.apk(\.part\d+|\.parts\.json)?$/.test(f)) fs.rmSync(path.join(pub, f));
const PART = 20 * 1024 * 1024;
const bytes = fs.readFileSync(apk);
const partNames = [];
for (let i = 0; i * PART < bytes.length; i++) {
  const name = `Neevora.apk.part${i}`;
  fs.writeFileSync(path.join(pub, name), bytes.subarray(i * PART, (i + 1) * PART));
  partNames.push(name);
}
fs.writeFileSync(path.join(pub, 'Neevora.apk.parts.json'), JSON.stringify({ parts: partNames, size: bytes.length }) + '\n');
const info = {
  version,
  code,
  label,
  notes,
  size: fs.statSync(apk).size,
  date: new Date().toISOString(),
  url: '/app/Neevora.apk',
};
fs.writeFileSync(path.join(pub, 'version.json'), JSON.stringify(info, null, 2) + '\n');

// The changelog: every release's notes, newest first (shown in the app,
// in update notifications and on the website).
const logFile = path.join(pub, 'changelog.json');
let log = [];
try {
  log = JSON.parse(fs.readFileSync(logFile, 'utf8'));
} catch {
  log = [];
}
log = [{ version, label, notes, date: info.date }, ...log.filter((e) => e.version !== version)].slice(0, 50);
fs.writeFileSync(logFile, JSON.stringify(log, null, 2) + '\n');
writeChangelog(); // CHANGELOG.md on GitHub, from the same notes

run('node scripts/build-site.mjs'); // the website gets the same version
// New tables (CREATE ... IF NOT EXISTS: safe to run every time), then the code.
run('npx wrangler d1 execute neevora --remote --yes --file=schema.sql', path.join(root, 'worker'));
run('npx wrangler deploy', path.join(root, 'worker'));
console.log(`\n  ✓ Neevora ${label} is published. Phones will offer the update the next time Neevora checks.\n`);
