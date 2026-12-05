// Builds the Neevora Android app (signed release APK) and copies it to apk/.
//   npm run apk
//   npm run apk -- --debug    a debug build for testing (apk/Neevora-vX-debug.apk):
//                             same signing key, and its web view can be inspected
// The app is self-contained: its screens, Neev's own songs and the music
// catalog code all run on the phone, so it doesn't need this PC.
// Optional: neevora-app.json { "cloud": "https://neevora.<you>.workers.dev" }
// (the free cloud helper in worker/) for full YouTube songs and the owner's sheets.
// Needs: JDK 21 and the Android SDK (in %USERPROFILE%\Android).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = os.homedir();
const env = {
  ...process.env,
  JAVA_HOME: process.env.JAVA_HOME_21 || path.join(home, 'Android', 'jdk21'),
  ANDROID_HOME: process.env.ANDROID_HOME || path.join(home, 'Android', 'Sdk'),
  // Java on this PC can stall on IPv6 when Gradle downloads its parts.
  JAVA_OPTS: '-Djava.net.preferIPv4Stack=true',
  GRADLE_OPTS: '-Djava.net.preferIPv4Stack=true',
};
env.ANDROID_SDK_ROOT = env.ANDROID_HOME;
env.PATH = path.join(env.JAVA_HOME, 'bin') + path.delimiter + env.PATH;

let cloud = '';
try {
  cloud = JSON.parse(fs.readFileSync(path.join(root, 'neevora-app.json'), 'utf8')).cloud || '';
} catch {
  cloud = '';
}
if (cloud && !/^https:\/\/[a-z0-9.-]+$/i.test(cloud)) {
  console.error(`The cloud address in neevora-app.json must be https://… (now: ${cloud})`);
  process.exit(1);
}
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const run = (cmd, cwd = root) => execSync(cmd, { cwd, env, stdio: 'inherit' });

console.log(`\n  Building Neevora ${version} for Android`);
console.log(cloud ? `  Full songs and sheets: ${cloud}` : '  No cloud helper set: full YouTube songs off (30-second previews), Neev\'s songs in full.');
run('node scripts/make-seed.mjs'); // home page snapshot for an instant first open
run('npm run build');
run('npx cap sync android');

// Neev's own songs and covers go inside the app (they play offline).
const from = path.join(root, 'media', 'originals');
const to = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'public', 'media', 'originals');
fs.rmSync(to, { recursive: true, force: true });
fs.mkdirSync(to, { recursive: true });
for (const f of fs.readdirSync(from)) if (/\.(mp3|m4a|jpe?g|png)$/i.test(f)) fs.copyFileSync(path.join(from, f), path.join(to, f));

// A release build: what phones expect from an app (a debug build is refused by some phones).
const debug = process.argv.includes('--debug');
const task = debug ? 'assembleDebug' : 'assembleRelease';
run(process.platform === 'win32' ? '"' + path.join(root, 'android', 'gradlew.bat') + '" ' + task : './gradlew ' + task, path.join(root, 'android'));

const built = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', debug ? 'debug' : 'release', debug ? 'app-debug.apk' : 'app-release.apk');
const label = 'v' + version.replace(/(\.0)+$/, '');
const out = path.join(root, 'apk', `Neevora-${label}${debug ? '-debug' : ''}.apk`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.copyFileSync(built, out);
console.log(`\n  ✓ APK ready: ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)\n`);
