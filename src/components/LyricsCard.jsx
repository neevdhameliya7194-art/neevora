// Lyrics cards: pick a few lines of a song and share them as a picture,
// with the song's cover, its name and the Neevora logo.
// Styles: the song's cover (blurred), Neevora's colours, or night.
// Sizes: a post (4:5) or a story (9:16).
import GlidePill from './GlidePill.jsx';
import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { canvasBlob, loadImage, saveImage, shareImage } from '../lib/shareimage.js';
import { toast } from '../state/ui.js';

export const MAX_LINES = 4;
const W = 1080;
const STYLES = [
  ['cover', 'Cover'],
  ['neevora', 'Neevora'],
  ['night', 'Night'],
];
const SIZES = [
  ['post', 'Post', 1350],
  ['story', 'Story', 1920],
];
const FONT = "'Plus Jakarta Sans', system-ui, sans-serif";

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Words wrapped to fit a width.
function wrap(ctx, text, width) {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (ctx.measureText(next).width > width && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function cover(ctx, img, x, y, w, h) {
  const k = Math.max(w / img.width, h / img.height);
  const iw = img.width * k;
  const ih = img.height * k;
  ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

export async function drawLyricsCard(canvas, { lines, track, style = 'cover', size = 'post', art, logo }) {
  const H = SIZES.find((s) => s[0] === size)?.[2] || 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  await document.fonts?.ready;

  // Background
  if (style === 'cover' && art) {
    ctx.save();
    ctx.filter = 'blur(60px) saturate(1.3)';
    cover(ctx, art, -120, -120, W + 240, H + 240);
    ctx.restore();
    ctx.fillStyle = 'rgba(13, 1, 21, 0.55)';
    ctx.fillRect(0, 0, W, H);
  } else if (style === 'night' || (style === 'cover' && !art)) {
    ctx.fillStyle = '#0d0115';
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W * 0.75, H * 0.2, 0, W * 0.75, H * 0.2, W);
    g.addColorStop(0, 'rgba(255, 79, 191, 0.38)');
    g.addColorStop(1, 'rgba(255, 79, 191, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const g2 = ctx.createRadialGradient(W * 0.15, H * 0.85, 0, W * 0.15, H * 0.85, W);
    g2.addColorStop(0, 'rgba(138, 63, 252, 0.4)');
    g2.addColorStop(1, 'rgba(138, 63, 252, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#8a3ffc');
    g.addColorStop(0.45, '#ad3ef0');
    g.addColorStop(0.75, '#d935c6');
    g.addColorStop(1, '#ff4fbf');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(13, 1, 21, 0.18)';
    ctx.fillRect(0, 0, W, H);
  }

  const pad = 90;
  // Song: small cover + title + artist
  const top = size === 'story' ? 240 : 110;
  const thumb = 150;
  if (art) {
    ctx.save();
    roundRect(ctx, pad, top, thumb, thumb, 26);
    ctx.clip();
    cover(ctx, art, pad, top, thumb, thumb);
    ctx.restore();
  }
  const tx = art ? pad + thumb + 34 : pad;
  const tw = W - tx - pad;
  ctx.fillStyle = '#fff';
  ctx.font = `800 46px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  const title = wrap(ctx, track.title || '', tw).slice(0, 2);
  title.forEach((t, i) => ctx.fillText(t, tx, top + 58 + i * 54));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(wrap(ctx, track.artist || '', tw)[0] || '', tx, top + 58 + title.length * 54 + 6);

  // The lines: as big as fits
  const area = { x: pad, y: top + thumb + 90, w: W - pad * 2, h: H - (top + thumb + 90) - 230 };
  let fs = 84;
  let wrapped;
  for (; fs >= 40; fs -= 4) {
    ctx.font = `800 ${fs}px ${FONT}`;
    wrapped = lines.map((l) => wrap(ctx, l, area.w));
    const total = wrapped.reduce((n, w) => n + w.length, 0) * fs * 1.22 + (lines.length - 1) * fs * 0.45;
    if (total <= area.h) break;
  }
  const lh = fs * 1.22;
  const total = wrapped.reduce((n, w) => n + w.length, 0) * lh + (lines.length - 1) * fs * 0.45;
  let y = area.y + Math.max(0, (area.h - total) / 2) + fs;
  ctx.fillStyle = '#fff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
  ctx.shadowBlur = 24;
  for (const w of wrapped) {
    for (const t of w) {
      ctx.fillText(t, area.x, y);
      y += lh;
    }
    y += fs * 0.45;
  }
  ctx.shadowBlur = 0;

  // Neevora mark
  const by = H - (size === 'story' ? 200 : 110);
  if (logo) ctx.drawImage(logo, pad, by - 52, 74, 52);
  ctx.fillStyle = '#fff';
  ctx.font = `700 38px ${FONT}`;
  ctx.fillText('Neevora', pad + (logo ? 90 : 0), by - 12);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.font = `500 24px ${FONT}`;
  ctx.textAlign = 'right';
  // Neevora Originals: the artist's own words (no credit line); others come from LRCLIB.
  if (!String(track.id || '').startsWith('own:')) ctx.fillText('Lyrics from LRCLIB', W - pad, by - 14);
  ctx.textAlign = 'left';
}

export default function LyricsCard({ lines, track, onClose }) {
  const canvas = useRef(null);
  const [style, setStyle] = useState('cover');
  const [size, setSize] = useState('post');
  const [imgs, setImgs] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([loadImage(track.artwork), loadImage('/logo-mark.png')]).then(([art, logo]) => alive && setImgs({ art, logo }));
    return () => {
      alive = false;
    };
  }, [track.artwork]);

  useEffect(() => {
    if (imgs && canvas.current) drawLyricsCard(canvas.current, { lines, track, style, size, ...imgs });
  }, [imgs, lines, track, style, size]);

  const name = `${track.title || 'lyrics'} - Neevora`;
  const act = async (fn) => {
    setBusy(true);
    try {
      const blob = await canvasBlob(canvas.current);
      await fn(blob);
    } catch (e) {
      toast(e.message || "Couldn't make the picture");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} className="ly-card-dialog" label="Lyrics card">
        <h2>Lyrics card</h2>
        <div className={'ly-card-preview ly-card-preview--' + size}>{imgs ? <canvas ref={canvas} /> : <canvas ref={canvas} className="is-loading" />}</div>
        <div className="ly-card-options">
          <div className="segmented" role="group" aria-label="Style">
            <GlidePill />
            {STYLES.map(([id, label]) => (
              <button key={id} className={style === id ? 'on' : ''} onClick={() => setStyle(id)} aria-pressed={style === id}>
                {label}
              </button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Size">
            <GlidePill />
            {SIZES.map(([id, label]) => (
              <button key={id} className={size === id ? 'on' : ''} onClick={() => setSize(id)} aria-pressed={size === id}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="dialog-actions">
          <button className="btn" disabled={busy || !imgs} onClick={() => act((b) => saveImage(b, { name }).then(() => toast('Saved to your pictures')))}>
            <Icon name="download" size={18} /> Save
          </button>
          <button className="btn btn--accent" disabled={busy || !imgs} onClick={() => act((b) => shareImage(b, { name, title: 'Share lyrics', text: `${track.title} · ${track.artist} — on Neevora` }))}>
            <Icon name="link" size={18} /> Share
          </button>
        </div>
    </Modal>
  );
}
