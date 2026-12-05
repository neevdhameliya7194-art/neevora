import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Neevora's version (package.json), shown next to the name in the app.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// The Android app's free cloud helper (see neevora-app.json and worker/).
let appCloud = '';
try {
  appCloud = JSON.parse(readFileSync(new URL('./neevora-app.json', import.meta.url), 'utf8')).cloud || '';
} catch {
  appCloud = '';
}

export default defineConfig({
  plugins: [react()],
  define: {
    __NEEVORA_VERSION__: JSON.stringify(version),
    __NEEVORA_CLOUD__: JSON.stringify(appCloud),
    // The website on the free cloud (npm run site): works like the app, no PC needed.
    __NEEVORA_HOSTED__: JSON.stringify(process.env.NEEVORA_HOSTED === '1'),
  },
  build: {
    // Tell the CSS optimiser which browsers Neevora supports. Without this it
    // dropped the standard `backdrop-filter` (keeping only Safari's
    // `-webkit-` copy), so glass overlays weren't blurred in Chrome/Android.
    cssTarget: ['chrome111', 'edge111', 'firefox114', 'safari16.4'],
  },
});
