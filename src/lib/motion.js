// Touch gestures and direction-aware motion for the player.
//  - Mini player (phones/tablets): drag left = next song, right = previous,
//    up = open the player. The bar follows your finger and springs back.
//  - Open player sheet: drag down on its top area to close it.
//  - Song changes slide in from the side you moved towards.
// Everything moves with `transform` only, written once per frame.
import { next, player, prev } from '../state/player.js';
import { closeNowPlayingNow, openNowPlaying, ui } from '../state/ui.js';

const root = document.documentElement;
const calm = () => root.classList.contains('no-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
// Light effects (older, low-memory phones): only the basic motion, no extras.
const lite = () => root.classList.contains('lite');
const narrow = () => !matchMedia('(min-width: 1100px)').matches;

/* ---------- Which way did the song change? ---------- */
let lastIndex = player.get().index;
let lastId = player.get().queue[lastIndex]?.id;
player.subscribe(() => {
  const s = player.get();
  const id = s.queue[s.index]?.id;
  if (id === lastId) return;
  root.dataset.dir = s.index < lastIndex ? 'back' : 'forward';
  lastIndex = s.index;
  lastId = id;
});

/* ---------- A small drag helper ----------
   One set of listeners on the page; `selector` picks the element to drag,
   so it keeps working when React replaces the bar or the sheet. */
function drag(selector, { axis, onMove, onEnd, start }) {
  let el = null;
  let x0 = 0;
  let y0 = 0;
  let dx = 0;
  let dy = 0;
  let t0 = 0;
  let locked = null; // 'x' | 'y' | 'none' once we know which way the finger is going
  let frame = 0;
  let id = null;
  let draggedAt = 0;

  // A drag is not a tap: ignore the click that comes right after one.
  document.addEventListener(
    'click',
    (c) => {
      if (performance.now() - draggedAt < 400 && c.target.closest?.(selector)) {
        c.stopPropagation();
        c.preventDefault();
      }
    },
    { capture: true },
  );
  const paint = () => {
    frame = 0;
    if (el) onMove(el, dx, dy);
  };
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'mouse' || !narrow()) return;
      const target = e.target.closest?.(selector);
      if (!target || (start && !start(target, e))) return;
      el = target;
      id = e.pointerId;
      x0 = e.clientX;
      y0 = e.clientY;
      dx = dy = 0;
      t0 = performance.now();
      locked = null;
    },
    { passive: true },
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== id || !el) return;
      dx = e.clientX - x0;
      dy = e.clientY - y0;
      if (!locked && Math.hypot(dx, dy) > 8) {
        locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (!axis.includes(locked)) locked = 'none';
        else el.classList.add('dragging');
      }
      if (locked && locked !== 'none' && !frame) frame = requestAnimationFrame(paint);
    },
    { passive: true },
  );
  const finish = (e) => {
    if (e.pointerId !== id || !el) return;
    id = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    el.classList.remove('dragging');
    if (locked && locked !== 'none') {
      const ms = Math.max(1, performance.now() - t0);
      draggedAt = performance.now();
      onEnd(el, dx, dy, { vx: dx / ms, vy: dy / ms, axis: locked, cancelled: e.type === 'pointercancel' });
    }
    locked = null;
    el = null;
  };
  document.addEventListener('pointerup', finish);
  document.addEventListener('pointercancel', finish);
}

function settle(el, transform) {
  el.classList.add('settling');
  el.style.transform = transform;
  const done = () => {
    el.classList.remove('settling');
    el.removeEventListener('transitionend', done);
  };
  el.addEventListener('transitionend', done);
  setTimeout(done, 600);
}

/* ---------- Pictures fade in when they arrive ----------
   A picture that isn't downloaded yet is hidden, then fades in once it
   loads. Pictures already in the cache just appear. */
function initImageFade() {
  const reveal = (img) => {
    if (!img.classList.contains('img-wait')) return;
    img.classList.remove('img-wait');
    if (calm() || lite()) return;
    img.classList.add('img-in');
    // Hand back to the picture's own animations (e.g. the breathing cover).
    img.addEventListener('animationend', () => img.classList.remove('img-in'), { once: true });
  };
  const watch = (img) => {
    if (img.complete || img.classList.contains('img-wait') || img.closest('.welcome, .np-yt') || img.matches('.np-art, .bar-art')) return; // these pop in on their own
    img.classList.add('img-wait');
    setTimeout(() => reveal(img), 8000); // never leave a picture hidden
  };
  const scan = (node) => {
    if (node.nodeType !== 1) return;
    if (node.tagName === 'IMG') watch(node);
    else node.querySelectorAll?.('img').forEach(watch);
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') watch(m.target);
      else m.addedNodes.forEach(scan);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  const done = (e) => e.target.tagName === 'IMG' && reveal(e.target);
  document.addEventListener('load', done, true);
  document.addEventListener('error', done, true);
}

/* ---------- Opening the player: the cover flies up from the mini player ----------
   On phones, when the player sheet opens, its big cover starts exactly where
   the small cover sits in the mini player and grows into place while the
   sheet rises (a "shared element" move). Full effects only. */
function initCoverFlight() {
  let wasOpen = ui.get().npOpen;
  ui.subscribe(() => {
    const { npOpen, npFull } = ui.get();
    const opening = npOpen && !wasOpen;
    wasOpen = npOpen;
    if (!opening || npFull || calm() || lite() || !narrow()) return;
    const from = document.querySelector('.bar .bar-art');
    const a = from?.getBoundingClientRect();
    if (!a || !a.width) return;
    // Wait for React to draw the open sheet, then measure the big cover.
    requestAnimationFrame(() => {
      const to = document.querySelector('.np.np--open .np-art');
      if (!to?.animate) return;
      const b = to.getBoundingClientRect();
      if (!b.width) return;
      const z = parseFloat(getComputedStyle(root).getPropertyValue('--z')) || 1;
      const dx = (a.left + a.width / 2 - (b.left + b.width / 2)) / z;
      // The sheet itself starts lower and rises; the cover's flight is measured from its final place.
      const dy = (a.top + a.height / 2 - (b.top + b.height / 2)) / z;
      const k = a.width / b.width;
      to.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${k})`, borderRadius: '50%', opacity: 0.9 },
          { transform: 'translate(0, 0) scale(1)', borderRadius: getComputedStyle(to).borderRadius, opacity: 1 },
        ],
        { duration: 560, easing: 'cubic-bezier(0.2, 0.9, 0.1, 1)' },
      );
    });
  });
}

/* ---------- Menus and pop-ups leave softly ----------
   React removes them at once; a still copy fades out in their place. */
function initSoftExit() {
  new MutationObserver((list) => {
    if (calm() || lite()) return;
    for (const m of list) {
      for (const node of m.removedNodes) {
        if (node.nodeType !== 1 || !node.matches('.menu, .dialog') || node.classList.contains('leaving') || !m.target.isConnected) continue;
        const copy = node.cloneNode(true);
        copy.classList.add('leaving');
        copy.inert = true;
        copy.setAttribute('aria-hidden', 'true');
        copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
        m.target.append(copy);
        const timing = { duration: 170, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' };
        const card = copy.querySelector('.dialog-card') || copy;
        card.animate([{ transform: 'none' }, { transform: 'translateY(6px) scale(0.96)' }], timing);
        copy.animate([{ opacity: 1 }, { opacity: 0 }], timing);
        setTimeout(() => copy.remove(), 180);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
}

export function initMotion() {
  initImageFade();
  initSoftExit();
  initCoverFlight();

  /* ---------- Mini player: left = next, right = previous, up = open ---------- */
  drag('.bar:not(.bar--empty) .bar-left', {
    axis: ['x', 'y'],
    start: (el, e) => !e.target.closest('button, a'),
    onMove(el, dx, dy) {
      if (calm()) return;
      if (Math.abs(dx) >= Math.abs(dy)) el.style.transform = `translateX(${dx * 0.6}px)`;
      else el.style.transform = `translateY(${Math.min(0, dy) * 0.4}px)`;
      el.style.opacity = String(1 - Math.min(0.5, Math.abs(dx) / 400));
    },
    onEnd(el, dx, dy, { vx, vy, axis, cancelled }) {
      el.style.opacity = '';
      settle(el, '');
      if (cancelled) return;
      if (axis === 'x' && (Math.abs(dx) > 70 || Math.abs(vx) > 0.5)) {
        if (dx < 0) next();
        else prev();
      } else if (axis === 'y' && (dy < -50 || vy < -0.5)) {
        openNowPlaying();
      }
    },
  });

  /* ---------- Open player sheet: drag down from its top area to close ---------- */
  drag('.np.np--open:not(.np--full)', {
    axis: ['y'],
    start: (el, e) => !!e.target.closest('.np-head, .np-tabs') && !e.target.closest('.np-head button, .np-head a'),
    onMove(el, dx, dy) {
      el.style.transform = `translateY(${Math.max(0, dy)}px)`;
    },
    onEnd(el, dx, dy, { vy, cancelled }) {
      if (!cancelled && (dy > 120 || vy > 0.6)) {
        settle(el, 'translateY(100%)');
        setTimeout(() => {
          closeNowPlayingNow();
          requestAnimationFrame(() => (el.style.transform = ''));
        }, 260);
      } else settle(el, '');
    },
  });
}
