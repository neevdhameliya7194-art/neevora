// Neevora server: serves the web app and a small /api that talks to
// Apple's public music catalog (search, charts, albums, artists) and the
// YouTube Data API (to find the full-length version of a song).
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.js';
import { youtubeEnabled } from './youtube.js';
import { serveMedia } from './originals.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const isProd = process.argv.includes('--prod');
const port = Number(process.env.PORT) || (isProd ? 8080 : 5173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

async function serveStatic(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname);
  let file = path.join(dist, pathname);
  if (file !== dist && !file.startsWith(dist + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const stat = await fsp.stat(file);
    if (stat.isDirectory()) file = path.join(file, 'index.html');
  } catch {
    file = path.join(dist, 'index.html'); // single-page app fallback
  }
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

if (isProd && !fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('No build found. Run "npm run build" first, then "npm start".');
  process.exit(1);
}

const server = http.createServer();
let vite = null;
if (!isProd) {
  const { createServer } = await import('vite');
  vite = await createServer({
    root,
    appType: 'spa',
    server: { middlewareMode: true, hmr: { server } },
  });
}

// Development only: lets a desktop browser test the Android app's on-phone
// requests (which the app makes directly, without a browser's cross-site limits).
const PHONE_HOSTS = /^(itunes\.apple\.com|rss\.marketingtools\.apple\.com|api\.deezer\.com|en\.wikipedia\.org|lrclib\.net|localhost|127\.0\.0\.1|[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev)$/;
async function phoneRelay(req, res) {
  let target;
  try {
    target = new URL(new URL(req.url, 'http://local').searchParams.get('url'));
  } catch {
    return res.writeHead(400).end();
  }
  if (!PHONE_HOSTS.test(target.hostname) || target.port === String(port)) return res.writeHead(403).end('Host not allowed');
  let headers = {};
  try {
    headers = JSON.parse(req.headers['x-relay-headers'] || '{}');
  } catch {
    headers = {};
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try {
    const r = await fetch(target, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream' });
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.writeHead(502).end(String(e.message));
  }
}

server.on('request', (req, res) => {
  if (!isProd && req.url.startsWith('/__phone-fetch?')) return phoneRelay(req, res);
  if (req.url.startsWith('/api/')) return handleApi(req, res);
  // Song files and covers ("?import" = the dev server loading the songs list as code)
  if (req.url.startsWith('/media/') && !(vite && req.url.includes('?'))) return serveMedia(req, res);
  if (vite) return vite.middlewares(req, res);
  return serveStatic(req, res);
});

server.listen(port, () => {
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${port}`);
  console.log(`\n  Neevora is running (${isProd ? 'production' : 'development'})`);
  console.log(`  Open:      http://localhost:${port}`);
  for (const url of lan) console.log(`  On Wi-Fi:  ${url}`);
  console.log(
    youtubeEnabled()
      ? '  Full songs: ON (YouTube key found)\n'
      : '  Full songs: OFF — add YOUTUBE_API_KEY to .env for full-length playback (30s previews until then)\n',
  );
});
