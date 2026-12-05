// Downloads the Android app's viewer, plays and feedback sheets from
// Neevora's cloud helper into data/ (app-viewers.csv, app-plays.csv, app-feedback.csv).
//   npm run cloud-sheets
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const cloud = JSON.parse(fs.readFileSync(path.join(root, 'neevora-app.json'), 'utf8')).cloud;
const token = process.env.NEEVORA_ADMIN_TOKEN;
if (!cloud || !token) {
  console.error('Deploy the cloud helper first (npm run cloud:deploy).');
  process.exit(1);
}
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
for (const name of ['viewers', 'plays', 'feedback', 'community', 'reports']) {
  const res = await fetch(`${cloud}/sheets/${name}.csv`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    console.error(`  ${name}: failed (${res.status})`);
    continue;
  }
  const file = path.join(root, 'data', `app-${name}.csv`);
  fs.writeFileSync(file, await res.text());
  console.log(`  ✓ ${path.relative(root, file)}`);
}
// Today's YouTube quota (free: 10,000 units a day; Neevora stops at 9,500).
const q = await fetch(`${cloud}/sheets/quota.json`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
if (q) console.log(`  YouTube quota today (${q.day}, Pacific time): ${q.units} of ${q.limit} units${q.exhausted ? ' (used up until midnight Pacific)' : ''}`);
