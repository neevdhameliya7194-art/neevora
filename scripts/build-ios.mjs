// Prepares the iPhone / iPad app (ios/, a Capacitor + Xcode project).
//   npm run ios
// Runs on any computer (Windows too): it builds the screens, copies them and
// Neev's own songs into ios/, and sets the app's icon, launch screen and
// version. Turning ios/ into an installable .ipa needs Apple's Xcode, which
// only runs on a Mac; see README → "iPad and iPhone" (or the free GitHub
// build in .github/workflows/ios.yml).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });
const app = path.join(root, 'ios', 'App', 'App');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

if (!process.argv.includes('--assets-only')) {
  run('node scripts/make-seed.mjs'); // home page snapshot for an instant first open
  run('npm run build');
  run('npx cap sync ios');

  // Neev's own songs and covers go inside the app (they play offline).
  const from = path.join(root, 'media', 'originals');
  const to = path.join(app, 'public', 'media', 'originals');
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) if (/\.(mp3|m4a|jpe?g|png)$/i.test(f)) fs.copyFileSync(path.join(from, f), path.join(to, f));
}

// App icon: one 1024px square without transparency (iOS rounds the corners itself).
const BG = { r: 6, g: 3, b: 18, alpha: 1 };
await sharp(path.join(root, 'public', 'icon-maskable-512.png'))
  .resize(1024, 1024, { kernel: 'lanczos3' })
  .flatten({ background: BG })
  .png()
  .toFile(path.join(app, 'Assets.xcassets', 'AppIcon.appiconset', 'AppIcon-512@2x.png'));

// Launch screen: the logo on Neevora's dark background (the same as the boot screen).
const logo = await sharp(path.join(root, 'public', 'icon-512.png')).resize(520, 520).png().toBuffer();
const splash = await sharp({ create: { width: 2732, height: 2732, channels: 4, background: BG } })
  .composite([{ input: logo, gravity: 'center' }])
  .png()
  .toBuffer();
for (const f of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
  fs.writeFileSync(path.join(app, 'Assets.xcassets', 'Splash.imageset', f), splash);
}

// Version: the same as the Android app ("1.3.0", build 10300).
const [a = 0, b = 0, c = 0] = version.split('.').map(Number);
const pbx = path.join(root, 'ios', 'App', 'App.xcodeproj', 'project.pbxproj');
let proj = fs.readFileSync(pbx, 'utf8');
proj = proj.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`).replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${a * 10000 + b * 100 + c};`);
fs.writeFileSync(pbx, proj);

console.log(`\n  ✓ iPhone / iPad project ready in ios/ (Neevora ${version}). Build the .ipa with Xcode on a Mac, or with .github/workflows/ios.yml.\n`);
