import { useEffect, useState } from 'react';

const SIZE = 72;
const bakedCache = new Map();

// The cover, blurred and coloured once, as a small picture (null: use the live blur;
// undefined: still working on it).
function bake(src, blur) {
  const key = src + '|' + blur;
  if (bakedCache.has(key)) return Promise.resolve(bakedCache.get(key));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = SIZE;
        const ctx = c.getContext('2d');
        // The screen is ~20× wider than this picture: scale the blur to match.
        ctx.filter = `blur(${Math.max(1.5, blur / 22).toFixed(1)}px) saturate(1.7) brightness(0.85)`;
        // Drawn a little larger than the canvas, so the blur doesn't fade the edges.
        ctx.drawImage(img, -SIZE * 0.15, -SIZE * 0.15, SIZE * 1.3, SIZE * 1.3);
        const url = c.toDataURL('image/jpeg', 0.85);
        const out = { url, color: mainColour(ctx) };
        if (bakedCache.size > 30) bakedCache.clear();
        bakedCache.set(key, out);
        resolve(out);
      } catch {
        resolve(null); // the picture's server doesn't allow reading it
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
    setTimeout(() => resolve(null), 5000);
  });
}

// The cover's strongest colour (its most colourful bright pixels, averaged),
// for tinting the app's glass and lights to match the song.
function mainColour(ctx) {
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  let r = 0;
  let g = 0;
  let b = 0;
  let w = 0;
  for (let i = 0; i < data.length; i += 16) {
    const R = data[i];
    const G = data[i + 1];
    const B = data[i + 2];
    const max = Math.max(R, G, B);
    const sat = max ? (max - Math.min(R, G, B)) / max : 0;
    const k = sat * sat * (max / 255) + 0.02;
    r += R * k;
    g += G * k;
    b += B * k;
    w += k;
  }
  const hex = (v) => Math.round(Math.min(255, v)).toString(16).padStart(2, '0');
  // Lifted a little so a dark cover still gives a visible tint.
  const lift = Math.max(1, 150 / Math.max(r / w, g / w, b / w, 1));
  return '#' + hex((r / w) * lift) + hex((g / w) * lift) + hex((b / w) * lift);
}

function useBakedArt(src, blur) {
  const [out, setOut] = useState({ src: null, url: undefined });
  useEffect(() => {
    if (!src) return;
    let alive = true;
    bake(src, blur).then((url) => alive && setOut({ src, url }));
    return () => {
      alive = false;
    };
  }, [src, blur]);
  return src && out.src === src ? out.url : undefined; // { url, color } | null | undefined
}
import { useStore } from '../lib/store.js';
import { player } from '../state/player.js';
import { SCENES, background, photo } from '../state/background.js';

// The "room" behind the floating glass. Three kinds:
//  - artwork: the current song's cover, blurred, over soft light
//  - scene:   animated colour light (Aurora, Sunset, Ocean...)
//  - photo:   the listener's own picture
export default function Ambient() {
  const art = useStore(player, (s) => s.queue[s.index]?.artwork || null);
  const bg = useStore(background);
  const photoSrc = useStore(photo, (s) => s.src);

  const mode = bg.mode === 'photo' && !photoSrc ? 'artwork' : bg.mode;
  const scene = SCENES.find((s) => s.id === (mode === 'scene' ? bg.scene : 'neevora')) || SCENES[0];
  const image = mode === 'photo' ? photoSrc : mode === 'artwork' ? art : null;

  const style = {
    '--blur': bg.blur + 'px',
    '--blur-n': bg.blur,
    '--dim': bg.dim,
    '--c1': scene.colors[0],
    '--c2': scene.colors[1],
    '--c3': scene.colors[2],
    '--base': scene.base,
  };

  // The song's cover, blurred once per song into a tiny picture that's then
  // stretched to fill the screen (it looks the same as a live blur, but the
  // phone doesn't have to re-blur the whole screen on every frame, which made
  // music stutter in Full effects). Covers that can't be read keep the live blur.
  const baked = useBakedArt(mode === 'artwork' ? image : null, bg.blur);
  const cover = baked?.color || null;

  // The glass and lights take the scene's colours, or the cover's own colour
  // when the background is the song's cover (so the whole app matches the song).
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty('--scene-c1', cover || scene.colors[0]);
    root.setProperty('--scene-base', cover ? `color-mix(in srgb, ${cover} 18%, #0b0410)` : scene.base);
    document.documentElement.classList.toggle('cover-bg', Boolean(cover));
  }, [scene, cover]);
  if (cover) {
    style['--c1'] = cover;
    style['--c2'] = cover;
    style['--base'] = `color-mix(in srgb, ${cover} 22%, #0b0410)`;
  }

  return (
    <div className={`ambient ambient--${mode}${bg.motion ? '' : ' ambient--still'}`} style={style} aria-hidden="true">
      <div key={'scene:' + scene.id} className="ambient-layer">
        <span className="orb orb--a" />
        <span className="orb orb--b" />
        <span className="orb orb--c" />
      </div>
      {image && (mode !== 'artwork' || baked !== undefined) && (
        <img key={image.length + image.slice(-80)} className={'ambient-art' + (baked ? ' is-baked' : '')} src={baked?.url || image} alt="" />
      )}
      <div className="ambient-dim" />
    </div>
  );
}
