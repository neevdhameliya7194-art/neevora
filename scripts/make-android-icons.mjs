// Android app icons and splash screen, made from Neevora's finished icon
// (public/icon-512.png and public/icon-maskable-512.png, built by `npm run icons`).
// The icon artwork itself is not changed: it is only resized and placed.
//   node scripts/make-android-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
const rounded = path.join(root, 'public', 'icon-512.png'); // the icon with its own rounded corners
const square = path.join(root, 'public', 'icon-maskable-512.png'); // the same icon, square, for phones that shape icons themselves

// The icon's own dark background colour, taken from the artwork (inside the rounded edge).
const { data } = await sharp(rounded).extract({ left: 40, top: 256, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
const bg = '#' + [data[0], data[1], data[2]].map((v) => v.toString(16).padStart(2, '0')).join('');

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const write = async (buf, dir, file) => {
  fs.mkdirSync(path.join(res, dir), { recursive: true });
  await sharp(buf).png().toFile(path.join(res, dir, file));
};
const circleMask = (px) => Buffer.from(`<svg width="${px}" height="${px}"><circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}" fill="#fff"/></svg>`);

for (const [d, k] of Object.entries(DENSITIES)) {
  // Older Android (before 8): the icon exactly as designed.
  const legacy = Math.round(48 * k);
  await write(await sharp(rounded).resize(legacy, legacy).toBuffer(), `mipmap-${d}`, 'ic_launcher.png');
  await write(
    await sharp(square).resize(legacy, legacy).composite([{ input: circleMask(legacy), blend: 'dest-in' }]).png().toBuffer(),
    `mipmap-${d}`,
    'ic_launcher_round.png',
  );

  // Android 8+: a 108dp layer; the phone shows the middle ~72dp in its own shape
  // (circle, squircle…). The whole icon sits in the middle on its own background
  // colour, sized so even a round mask never cuts into the symbol.
  const layer = Math.round(108 * k);
  const inner = Math.round(82 * k); // the icon fills the visible shape; its N stays inside even a circle
  const fg = await sharp({ create: { width: layer, height: layer, channels: 4, background: bg } })
    .composite([{ input: await sharp(rounded).resize(inner, inner).toBuffer(), gravity: 'center' }])
    .png()
    .toBuffer();
  await write(fg, `mipmap-${d}`, 'ic_launcher_foreground.png');
}

// Background colour for the adaptive icon (matches the artwork)
fs.writeFileSync(
  path.join(res, 'values', 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${bg.toUpperCase()}</color>\n</resources>\n`,
);

// Splash screen: the icon centred on Neevora's dark background.
const SPLASH_BG = '#0d0115';
const splash = async (w, h) => {
  const s = Math.round(Math.min(w, h) * 0.28);
  return sharp({ create: { width: w, height: h, channels: 4, background: SPLASH_BG } })
    .composite([{ input: await sharp(rounded).resize(s, s).toBuffer(), gravity: 'center' }])
    .png()
    .toBuffer();
};
for (const dir of fs.readdirSync(res).filter((f) => f.startsWith('drawable'))) {
  const file = path.join(res, dir, 'splash.png');
  if (!fs.existsSync(file)) continue;
  const { width, height } = await sharp(file).metadata();
  await write(await splash(width, height), dir, 'splash.png');
}
// Android 12+ draws its own splash: the icon in a circle on a colour (240dp, ~160dp visible).
for (const [d, k] of Object.entries(DENSITIES)) {
  const px = Math.round(240 * k);
  const inner = Math.round(128 * k); // small enough that the rounded tile stays whole inside the round mask
  const icon = await sharp({ create: { width: px, height: px, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await sharp(rounded).resize(inner, inner).toBuffer(), gravity: 'center' }])
    .png()
    .toBuffer();
  await write(icon, `drawable-${d}`, 'splash_icon.png');
}
// The app window's background while Neevora starts: the logo centred, exactly
// like the boot screen in index.html, so there's never a dark gap.
fs.mkdirSync(path.join(res, 'drawable-nodpi'), { recursive: true });
await sharp(rounded).resize(512, 512).png().toFile(path.join(res, 'drawable-nodpi', 'boot_logo.png'));
fs.writeFileSync(
  path.join(res, 'drawable', 'boot_window.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/neevora_dark" />
    <item android:gravity="center" android:width="168dp" android:height="168dp">
        <bitmap android:src="@drawable/boot_logo" android:gravity="fill" android:filter="true" />
    </item>
</layer-list>
`,
);
console.log('Android icons and splash written. Icon background:', bg);

// Notification icon: Android draws it as a one-colour silhouette, so cut the
// bright "N" out of the logo as white on transparent (24dp at each density).
{
  const { data, info } = await sharp(path.join(root, 'public', 'icon-512.png')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0; i < info.width * info.height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const a = data[i * 4 + 3];
    // The N is bright and colourful; the tile behind it is near-black.
    const bright = Math.max(r, g, b);
    const alpha = a < 128 ? 0 : Math.max(0, Math.min(255, (bright - 70) * 3));
    out[i * 4] = 255;
    out[i * 4 + 1] = 255;
    out[i * 4 + 2] = 255;
    out[i * 4 + 3] = alpha;
  }
  const mask = sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png();
  const silhouette = await mask.toBuffer();
  for (const [d, k] of Object.entries(DENSITIES)) {
    const px = Math.round(24 * k);
    fs.mkdirSync(path.join(res, `drawable-${d}`), { recursive: true });
    await sharp(silhouette).trim().resize(px, px, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(path.join(res, `drawable-${d}`, 'ic_stat_neevora.png'));
  }
  console.log('Notification icon written.');
}
