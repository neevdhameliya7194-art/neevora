// Puts Neevora's cloud helper on Cloudflare's free plan.
//   (once)  npx wrangler login       - sign in to your free Cloudflare account
//   then    npm run cloud:deploy     - from the Neevora folder
// It creates the free database, sends the YouTube key from .env as a secret
// (never printed or stored in the app), deploys, and writes the address into
// neevora-app.json so the next `npm run apk` uses it.
import { execSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.join(here, '..');
const wrangler = (args, opts = {}) =>
  spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['wrangler', ...args], { cwd: here, encoding: 'utf8', shell: process.platform === 'win32', ...opts });
const must = (r, what) => {
  if (r.status !== 0) {
    console.error(`\n  ${what} failed:\n${(r.stderr || r.stdout || '').trim().slice(-1500)}`);
    process.exit(1);
  }
  return r.stdout || '';
};

// 0) Signed in?
const me = wrangler(['whoami']);
if (me.status !== 0 || /not authenticated|You are not logged in/i.test(me.stdout + me.stderr)) {
  console.error('\n  Sign in to Cloudflare first:  npx wrangler login   (in the worker folder)\n');
  process.exit(1);
}

// 1) The free database
const tomlFile = path.join(here, 'wrangler.toml');
let toml = fs.readFileSync(tomlFile, 'utf8');
if (/database_id = "local-only"/.test(toml)) {
  const list = wrangler(['d1', 'list', '--json']);
  let id = null;
  try {
    id = JSON.parse(list.stdout).find((d) => d.name === 'neevora')?.uuid || null;
  } catch {
    id = null;
  }
  if (!id) {
    const made = must(wrangler(['d1', 'create', 'neevora']), 'Creating the database');
    id = /database_id\s*=\s*"([0-9a-f-]{36})"/.exec(made)?.[1] || /"database_id":\s*"([0-9a-f-]{36})"/.exec(made)?.[1] || /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(made)?.[1];
  }
  if (!id) {
    console.error('  Could not read the new database ID.');
    process.exit(1);
  }
  toml = toml.replace(/database_id = "local-only".*$/m, `database_id = "${id}"`);
  fs.writeFileSync(tomlFile, toml);
  console.log('  ✓ Database ready');
}
must(wrangler(['d1', 'execute', 'neevora', '--remote', '--yes', '--file=schema.sql']), 'Setting up the database');

// 2) Songs already matched on this PC: copy the answers (no key, saves quota)
try {
  const cache = JSON.parse(fs.readFileSync(path.join(root, '.cache', 'youtube.json'), 'utf8'));
  const esc = (s) => String(s).replace(/'/g, "''");
  const rows = Object.entries(cache).map(([k, v]) => `INSERT OR IGNORE INTO cache (k, v, t) VALUES ('yt:${esc(k)}', '${esc(JSON.stringify(v))}', ${Date.now()});`);
  if (rows.length) {
    const file = path.join(here, '.seed.sql');
    fs.writeFileSync(file, rows.join('\n'));
    must(wrangler(['d1', 'execute', 'neevora', '--remote', '--yes', '--file=.seed.sql']), 'Copying saved song matches');
    fs.rmSync(file);
    console.log(`  ✓ ${rows.length} saved song matches copied`);
  }
} catch {
  /* nothing saved yet */
}

// 3) Secrets: the YouTube key (from .env) and the owner's sheet password
const envFile = path.join(root, '.env');
let envText = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
const ytKey = /^YOUTUBE_API_KEY=(.*)$/m.exec(envText)?.[1]?.trim();
if (ytKey) {
  must(wrangler(['secret', 'put', 'YOUTUBE_API_KEY'], { input: ytKey }), 'Saving the YouTube key');
  console.log('  ✓ YouTube key saved as a Cloudflare secret');
} else console.log('  ! No YOUTUBE_API_KEY in .env: full songs stay off');
let admin = /^NEEVORA_ADMIN_TOKEN=(.*)$/m.exec(envText)?.[1]?.trim();
if (!admin) {
  admin = crypto.randomBytes(24).toString('hex');
  envText += (envText.endsWith('\n') || !envText ? '' : '\n') + `NEEVORA_ADMIN_TOKEN=${admin}\n`;
  fs.writeFileSync(envFile, envText);
}
must(wrangler(['secret', 'put', 'ADMIN_TOKEN'], { input: admin }), 'Saving the sheets password');

// 4) Deploy
const out = must(wrangler(['deploy']), 'Deploying');
const url = /https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/.exec(out)?.[0];
if (!url) {
  console.log(out);
  console.error('  Deployed, but could not read its address. Put it in neevora-app.json as "cloud".');
  process.exit(1);
}
fs.writeFileSync(path.join(root, 'neevora-app.json'), JSON.stringify({ cloud: url }, null, 2) + '\n');
console.log(`\n  ✓ Neevora cloud is live: ${url}\n    Saved in neevora-app.json. Now run:  npm run apk\n`);
