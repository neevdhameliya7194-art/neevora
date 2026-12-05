// Builds Neevora's permanent website and puts it in the free cloud helper
// (worker/public), so PC users can open https://neevora.<you>.workers.dev
// any time, with this PC switched off.
//   npm run site            build only
//   npm run site:deploy     build and put it online
// The website runs the same code as the Android app: the catalog, lyrics and
// photos are fetched in the browser (through the cloud helper), and profiles,
// plays, feedback and full songs use the cloud helper, just like the app.
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.site-build');
const pub = path.join(root, 'worker', 'public');
const run = (cmd, env = {}) => execSync(cmd, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });

run('node scripts/make-seed.mjs'); // home page snapshot for an instant first open
fs.rmSync(out, { recursive: true, force: true });
run(`npx vite build --outDir "${out}" --emptyOutDir`, { NEEVORA_HOSTED: '1' });

// Replace the old website in worker/public, keeping the Android app files (app/).
fs.mkdirSync(pub, { recursive: true });
for (const f of fs.readdirSync(pub)) if (!['app', '_headers', '.well-known'].includes(f)) fs.rmSync(path.join(pub, f), { recursive: true, force: true });
fs.cpSync(out, pub, { recursive: true });
fs.rmSync(path.join(pub, 'sw.js'), { force: true }); // the website is always fresh from the cloud

// Neev's own songs and covers.
const from = path.join(root, 'media', 'originals');
const to = path.join(pub, 'media', 'originals');
fs.mkdirSync(to, { recursive: true });
for (const f of fs.readdirSync(from)) if (/\.(mp3|m4a|jpe?g|png)$/i.test(f)) fs.copyFileSync(path.join(from, f), path.join(to, f));

// Lets Android open shared-playlist links (/join/...) straight in the Neevora app.
// The fingerprint is the app's public signing certificate (android/keystore).
fs.mkdirSync(path.join(pub, '.well-known'), { recursive: true });
fs.writeFileSync(
  path.join(pub, '.well-known', 'assetlinks.json'),
  JSON.stringify(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.neevora.music',
          sha256_cert_fingerprints: ['2D:EC:8E:C1:28:98:F3:B6:D8:FF:62:4A:A8:7A:AA:88:C9:66:2A:42:20:80:A2:1E:43:67:FD:59:E4:65:94:2C'],
        },
      },
    ],
    null,
    2,
  ),
);

// Content-Security-Policy: the browser runs only Neevora's own code (plus the
// YouTube player and Google sign-in), so even if someone slipped a script into
// a song title or a page, it wouldn't run. The small script inside index.html
// is allowed by its fingerprint, worked out here on every build.
const inline = [...fs.readFileSync(path.join(pub, 'index.html'), 'utf8').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
  (m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`,
);
const csp = [
  "default-src 'self'",
  `script-src 'self' ${inline.join(' ')} https://www.youtube.com https://apis.google.com https://www.google.com https://www.gstatic.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:",
  'frame-src https://www.youtube.com https://www.youtube-nocookie.com https://neevora-80586.firebaseapp.com https://accounts.google.com https://www.google.com',
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

fs.writeFileSync(
  path.join(pub, '_headers'),
  // Every page: no MIME sniffing, no framing by other sites (clickjacking), no
  // <base>/plugin tricks, only Neevora's own scripts (CSP above), and only the
  // browser features Neevora uses (the microphone for spoken mood commands).
  `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN
  Content-Security-Policy: ${csp}
  Permissions-Policy: camera=(), geolocation=(), payment=(), usb=(), microphone=(self)

/app/*
  Access-Control-Allow-Origin: *
  Cache-Control: no-cache

/
  Cache-Control: no-cache

/index.html
  Cache-Control: no-cache

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/media/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400
`,
);
fs.rmSync(out, { recursive: true, force: true });
console.log('\n  ✓ Website ready in worker/public (put it online with: npm run site:deploy)\n');
if (process.argv.includes('--deploy')) execSync('npx wrangler deploy', { cwd: path.join(root, 'worker'), stdio: 'inherit' });
