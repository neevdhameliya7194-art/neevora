// Writes CHANGELOG.md from worker/public/app/changelog.json (every release's
// notes, newest first, kept by `npm run release`).  Run: node scripts/changelog-md.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'https://github.com/neevdhameliya7194-art/neevora';
const FIRST_ON_GITHUB = '1.3.9';
const codeOf = (v) => {
  const [a = 0, b = 0, c = 0] = String(v).split('.').map(Number);
  return a * 10000 + b * 100 + c;
};

export function writeChangelog() {
  const log = JSON.parse(fs.readFileSync(path.join(root, 'worker', 'public', 'app', 'changelog.json'), 'utf8'));
  const out = [
    '# Changelog',
    '',
    'Every Neevora release, newest first. The Android app shows the same notes after it updates.',
    'Download any version from [Releases](' + REPO + '/releases).',
    '',
  ];
  for (const e of log) {
    const day = e.date ? String(e.date).slice(0, 10) : '';
    const name = e.label || 'v' + e.version;
    // Releases on GitHub start at 1.3.9; older versions only have their notes.
    const title = codeOf(e.version) >= codeOf(FIRST_ON_GITHUB) ? `[${name}](${REPO}/releases/tag/v${e.version})` : name;
    out.push(`## ${title}${day ? ' - ' + day : ''}`, '', String(e.notes || '').trim(), '');
  }
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), out.join('\n'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeChangelog();
  console.log('  ✓ CHANGELOG.md written');
}
