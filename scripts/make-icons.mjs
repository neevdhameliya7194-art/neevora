// Builds all Neevora icons and the logo mark from the brand sheet
// (assets/brand-sheet.webp: the glowing ribbon "N" on a plum-black background).
// Run: npm run icons   (then: npm run android-icons)
//
//   public/logo-mark.png   the N alone, on transparency (opening animation, boot screen)
//   public/icon-512.png …  the app icon: the N on a glowing plum tile
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sheet = path.join(root, 'assets', 'brand-sheet.webp');
const pub = (f) => path.join(root, 'public', f);

// 1. Cut the big N out of the sheet. The sheet's background is a near-black
//    plum, so the N is lifted off it by its light: brightness above the
//    background becomes opacity. Its soft glow comes along with it.
const AREA = { left: 290, top: 64, width: 680, height: 474 };
const BG = [16, 1, 22];
const { data, info } = await sharp(sheet).extract(AREA).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info;
const out = Buffer.alloc(W * H * 4);
const FADE = 28; // px: the edges of the cut fade out so no straight line shows
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    const c = [0, 1, 2].map((k) => Math.max(0, data[i + k] - BG[k]));
    const m = Math.max(...c);
    const edge = Math.min(1, Math.min(x, y, W - 1 - x, H - 1 - y) / FADE);
    let a = Math.min(1, m / 200) * edge;
    // Cut the faint haze far from the ribbon so the mark has a clean edge.
    a = a < 0.06 ? 0 : (a - 0.06) / 0.94;
    const o = (y * W + x) * 4;
    if (a > 0) {
      const lift = m > 0 ? 255 / Math.max(m, 200) : 0; // keep the ribbon's colour at full strength
      out[o] = Math.min(255, Math.round(c[0] * lift + BG[0] * 0.4));
      out[o + 1] = Math.min(255, Math.round(c[1] * lift));
      out[o + 2] = Math.min(255, Math.round(c[2] * lift + BG[2] * 0.4));
    }
    out[o + 3] = Math.round(a * 255);
  }
}
const markFull = await sharp(out, { raw: { width: W, height: H, channels: 4 } }).trim({ threshold: 1 }).png().toBuffer();
const markMeta = await sharp(markFull).metadata();
await sharp(markFull).resize({ width: 640 }).png({ compressionLevel: 9, palette: false }).toFile(pub('logo-mark.png'));

// 2. The app icon: the N on a plum tile that glows from within, like the sheet's App Icon.
const TILE = 1024;
const tileSvg = (px, radius) => {
  const r = Math.round(px * radius);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}">
  <defs>
    <radialGradient id="g" cx="50%" cy="40%" r="75%">
      <stop offset="0" stop-color="#3c0b5e"/>
      <stop offset="0.45" stop-color="#22062f"/>
      <stop offset="1" stop-color="#0d0115"/>
    </radialGradient>
    <radialGradient id="b" cx="50%" cy="100%" r="45%">
      <stop offset="0" stop-color="#ff4fbf" stop-opacity="0.45"/>
      <stop offset="1" stop-color="#ff4fbf" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="e" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e0a2ff" stop-opacity="0.4"/>
      <stop offset="0.5" stop-color="#ad3ef0" stop-opacity="0.18"/>
      <stop offset="1" stop-color="#ff4fbf" stop-opacity="0.45"/>
    </linearGradient>
  </defs>
  <rect width="${px}" height="${px}" rx="${r}" fill="url(#g)"/>
  <rect width="${px}" height="${px}" rx="${r}" fill="url(#b)"/>
  ${radius > 0 ? `<rect x="${px * 0.006}" y="${px * 0.006}" width="${px * 0.988}" height="${px * 0.988}" rx="${r * 0.98}" fill="none" stroke="url(#e)" stroke-width="${px * 0.007}"/>` : ''}
</svg>`);
};
async function icon(px, { radius, scale }) {
  const w = Math.round(px * scale);
  const h = Math.round((w * markMeta.height) / markMeta.width);
  const n = await sharp(markFull).resize(w, h).png().toBuffer();
  return sharp(tileSvg(px, radius))
    .composite([{ input: n, left: Math.round((px - w) / 2), top: Math.round((px - h) / 2 + px * 0.01) }])
    .png()
    .toBuffer();
}

const rounded = await icon(TILE, { radius: 0.24, scale: 0.74 });
for (const [file, px] of [['icon-512.png', 512], ['icon-192.png', 192], ['logo.png', 256], ['favicon.png', 64]]) {
  await sharp(rounded).resize(px, px).png().toFile(pub(file));
}
// Full-bleed squares: the device rounds the corners itself.
await sharp(await icon(TILE, { radius: 0, scale: 0.6 })).resize(512, 512).png().toFile(pub('icon-maskable-512.png')); // Android safe zone
await sharp(await icon(TILE, { radius: 0, scale: 0.74 })).resize(180, 180).png().toFile(pub('apple-touch-icon.png'));

console.log(`Icons and logo-mark written to public/ (mark ${markMeta.width}x${markMeta.height})`);
