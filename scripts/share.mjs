// Share Neevora with anyone: builds the app, runs it in production mode on
// this computer and opens a free Cloudflare tunnel with a public https link.
//
//   npm run share        (Ctrl+C to stop sharing)
//
// The link works while this window is open and the computer is on.
// With a fixed ngrok address in neevora-app.json (needed by the Android app),
// that address is used every time. Otherwise a new Cloudflare link is made
// each time (Cloudflare's free "quick tunnels").
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = process.env.PORT || '8080';

function findCloudflared() {
  const candidates = [
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
    '/usr/local/bin/cloudflared',
    '/opt/homebrew/bin/cloudflared',
    '/usr/bin/cloudflared',
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try {
    execSync(process.platform === 'win32' ? 'where cloudflared' : 'which cloudflared', { stdio: 'ignore' });
    return 'cloudflared';
  } catch {
    return null;
  }
}

// The fixed address the Android app uses, if there is one.
let fixedUrl = '';
try {
  fixedUrl = JSON.parse(fs.readFileSync(path.join(root, 'neevora-app.json'), 'utf8')).server || '';
} catch {
  fixedUrl = '';
}
const useNgrok = /^https:\/\/[a-z0-9-]+\.ngrok(-free)?\.(app|dev)$/i.test(fixedUrl);

function findNgrok() {
  try {
    execSync(process.platform === 'win32' ? 'where ngrok' : 'which ngrok', { stdio: 'ignore' });
    return 'ngrok';
  } catch {
    const winget = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'ngrok.exe');
    return fs.existsSync(winget) ? winget : null;
  }
}

const cloudflared = useNgrok ? null : findCloudflared();
const ngrok = useNgrok ? findNgrok() : null;
if (useNgrok && !ngrok) {
  console.error('ngrok is not installed. On Windows run:  winget install --id Ngrok.Ngrok');
  process.exit(1);
}
if (!useNgrok && !cloudflared) {
  console.error('cloudflared is not installed. On Windows run:  winget install --id Cloudflare.cloudflared');
  process.exit(1);
}

console.log('\n  Building Neevora…');
execSync('npm run build', { cwd: root, stdio: 'ignore' });

// The Neevora server. It can be restarted (to load new code or songs)
// without closing the tunnel, so the public link stays the same.
let server = null;
let stopping = false;
let restarting = false;
function startServer() {
  console.log(`  Starting Neevora on port ${PORT}…`);
  server = spawn(process.execPath, ['--env-file-if-exists=.env', 'server/index.js', '--prod'], {
    cwd: root,
    env: { ...process.env, PORT },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  server.on('exit', () => {
    if (stopping) return;
    if (restarting) {
      restarting = false;
      return startServer();
    }
    console.log('  Neevora stopped unexpectedly — starting it again…');
    setTimeout(startServer, 1500);
  });
}
startServer();

// Type "r" + Enter here to rebuild and restart Neevora, keeping the same link.
process.stdin.setEncoding('utf8');
process.stdin.on('data', (line) => {
  if (line.trim().toLowerCase() !== 'r') return;
  console.log('\n  Rebuilding and restarting Neevora (the link stays the same)…');
  try {
    execSync('npm run build', { cwd: root, stdio: 'ignore' });
  } catch {
    console.log('  Build failed — keeping the current version running.');
    return;
  }
  restarting = true;
  server.kill('SIGINT');
});

console.log('  Opening the public link…');
const tunnel = useNgrok
  ? spawn(ngrok, ['http', `--url=${fixedUrl}`, '--log=stdout', '--log-format=logfmt', PORT], { cwd: root })
  : spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { cwd: root });

let shown = false;
const watch = (chunk) => {
  const text = String(chunk);
  if (useNgrok && /ERR_NGROK_\d+|authentication failed|authtoken/i.test(text) && !shown) {
    console.error('  ngrok problem: ' + (/msg="([^"]+)"/.exec(text)?.[1] || text.trim().slice(0, 300)));
    console.error('  Check that you ran "ngrok config add-authtoken …" and that the address in neevora-app.json is yours.');
  }
  const m = useNgrok
    ? /started tunnel.*url=(https:\/\/\S+)/.exec(text) && [fixedUrl]
    : /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text);
  if (m && !shown) {
    shown = true;
    fs.writeFileSync(path.join(root, 'share-link.txt'), m[0] + '\n');
    const line = '═'.repeat(m[0].length + 4);
    console.log(`\n  ╔${line}╗\n  ║  ${m[0]}  ║\n  ╚${line}╝`);
    console.log('  ✓ Neevora is public. Send this link to anyone.');
    console.log('    It stays live while this window is open. Press Ctrl+C to stop sharing.');
    console.log('    After changing Neevora, type r and press Enter to update it (same link).\n');
  }
};
tunnel.stdout.on('data', watch);
tunnel.stderr.on('data', watch);

const stop = () => {
  stopping = true;
  console.log('\n  Stopping sharing…');
  tunnel.kill();
  server?.kill('SIGINT');
  setTimeout(() => process.exit(0), 800);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
tunnel.on('exit', (code) => {
  if (stopping) return;
  console.error(`  The public link stopped (code ${code}). Check your internet connection, then run npm run share again.`);
  stopping = true;
  server?.kill('SIGINT');
  process.exit(code || 1);
});
