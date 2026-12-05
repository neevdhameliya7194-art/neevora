// Instant hover labels. The browser's own `title` tooltips wait about half a
// second before appearing (and can't be sped up), so Neevora draws its own:
//  - any element with a title (buttons like Shuffle, Repeat, Hide now playing)
//  - song, album and artist names that are cut off with "…" show in full
import { zoom } from '../state/settings.js';

const TRUNCATABLE = [
  '.track-title', '.track-sub a', '.track-sub > span', '.track-album', '.bar-title', '.bar-artist a', '.bar-artist span',
  '.card-title', '.card-sub', '.tile > span', '.side-item b', '.np-album b', '.np-next-row b', '.np-next-row small',
  '.q-text b', '.q-text small', '.top-result h3', '.song-popup b', '.song-popup em', '.lib-liked-preview span',
].join(',');

// Icon-only buttons: their accessible name doubles as the hover label.
const ICON_ONLY = '.icon-btn, .round-btn, .play-btn, .play-big, .card-play, .tile-play, .track-play, .np-expand';

let tip = null;
let current = null;

function ensureTip() {
  if (tip) return tip;
  tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  return tip;
}

function textFor(el) {
  // Move the native title into data-tip so the slow browser tooltip never shows.
  if (el.hasAttribute('title')) {
    const t = el.getAttribute('title');
    el.removeAttribute('title');
    if (t) el.dataset.tip = t;
  }
  if (el.dataset.tip) return el.dataset.tip;
  if (el.matches(ICON_ONLY)) return el.getAttribute('aria-label');
  if (el.matches(TRUNCATABLE) && el.scrollWidth > el.clientWidth + 1) return el.textContent.trim();
  return null;
}

function show(el, text) {
  const t = ensureTip();
  t.textContent = text;
  t.classList.remove('tip--below');
  t.classList.add('tip--on');
  const z = zoom();
  const r = el.getBoundingClientRect();
  // Screen pixels -> page pixels (the page may be zoomed in Settings).
  const vw = innerWidth / z;
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  let x = (r.left + r.width / 2) / z - w / 2;
  let y = r.top / z - h - 8;
  if (y < 6) {
    y = r.bottom / z + 8;
    t.classList.add('tip--below');
  }
  x = Math.max(6, Math.min(x, vw - w - 6));
  t.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function hide() {
  current = null;
  tip?.classList.remove('tip--on');
}

export function initTooltips() {
  if (!matchMedia('(hover: hover)').matches) return; // touch screens: no hover
  document.addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType === 'touch') return;
      let el = e.target.closest?.('[title], [data-tip], ' + ICON_ONLY);
      let text = el && textFor(el);
      if (!text) {
        el = e.target.closest?.(TRUNCATABLE);
        text = el && textFor(el);
      }
      if (!text) {
        if (current && !current.contains(e.target)) hide();
        return;
      }
      if (el === current) return;
      current = el;
      show(el, text);
    },
    { passive: true },
  );
  document.addEventListener('pointerout', (e) => {
    if (current && !current.contains(e.relatedTarget)) hide();
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
}
