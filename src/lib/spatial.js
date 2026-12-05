// Spatial hover effects: a soft light that follows the pointer across
// surfaces, and a gentle 3D tilt on cards. Mouse/pen only, not touch.
const LIT = '.card, .tile, .track:not(.track--head), .np-card, .top-result, .side-item, .mood, .q-row, .chip, .btn, .lib-liked, .side-link';
const TILT = '.card, .mood, .top-result, .lib-liked';

// Touch glow: a soft light blooms under the finger while you press and hold
// anything tappable, and fades when you lift it or start scrolling.
const PRESSABLE = LIT + ', .icon-btn, .play-btn, .play-big, .mobile-nav a, .np-tabs button, .card-play, .bar-left, .like, .menu-item, .set-row, .toggle';
function initTouchGlow() {
  let el = null;
  let x0 = 0;
  let y0 = 0;
  const release = () => {
    if (!el) return;
    const target = el;
    el = null;
    target.classList.remove('pressed');
    target.classList.add('released');
    setTimeout(() => target.classList.remove('released'), 450);
  };
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'mouse') return;
      if (document.documentElement.classList.contains('no-motion')) return;
      const target = e.target.closest?.(PRESSABLE);
      if (!target || target.disabled) return;
      release();
      const r = target.getBoundingClientRect();
      const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      target.style.setProperty('--mx', (e.clientX - r.left) / z + 'px');
      target.style.setProperty('--my', (e.clientY - r.top) / z + 'px');
      target.classList.remove('released');
      target.classList.add('pressed');
      el = target;
      x0 = e.clientX;
      y0 = e.clientY;
    },
    { passive: true },
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      if (el && Math.hypot(e.clientX - x0, e.clientY - y0) > 12) release(); // it's a scroll, not a press
    },
    { passive: true },
  );
  for (const type of ['pointerup', 'pointercancel', 'scroll']) document.addEventListener(type, release, { passive: true, capture: true });
}

// A soft ripple from the point you tap. One small element per press,
// animated with transform/opacity only, then removed.
const RIPPLE = '.btn, .chip, .side-link, .mobile-nav a, .np-tabs button, .tile, .play-big, .mode-pill';
function initRipple() {
  document.addEventListener(
    'pointerdown',
    (e) => {
      const root = document.documentElement;
      if (root.classList.contains('no-motion') || root.classList.contains('lite')) return; // light effects: no ripples
      const el = e.target.closest?.(RIPPLE);
      if (!el || el.disabled) return;
      const r = el.getBoundingClientRect();
      const z = parseFloat(getComputedStyle(root).zoom) || 1; // client coordinates vs. zoomed CSS pixels
      const size = Math.max(r.width, r.height) * 2.2;
      const clip = document.createElement('span');
      clip.className = 'ripple-clip';
      const dot = document.createElement('span');
      dot.className = 'ripple';
      dot.style.width = dot.style.height = size / z + 'px';
      dot.style.left = (e.clientX - r.left - size / 2) / z + 'px';
      dot.style.top = (e.clientY - r.top - size / 2) / z + 'px';
      clip.appendChild(dot);
      el.appendChild(clip);
      dot.addEventListener('animationend', () => clip.remove(), { once: true });
      setTimeout(() => clip.remove(), 900); // in case the animation never runs
    },
    { passive: true },
  );
}

export function initSpatial() {
  initRipple();
  initTouchGlow();
  if (!matchMedia('(hover: hover)').matches) return;
  let frame = 0;
  let last = null;

  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      last = e;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const el = last.target.closest?.(LIT);
        if (!el) return;
        const r = el.getBoundingClientRect();
        const x = last.clientX - r.left;
        const y = last.clientY - r.top;
        el.style.setProperty('--mx', x + 'px');
        el.style.setProperty('--my', y + 'px');
        if (el.matches(TILT) && !document.documentElement.classList.contains('no-motion') && !document.documentElement.classList.contains('lite')) {
          el.style.setProperty('--ry', ((x / r.width - 0.5) * 9).toFixed(2) + 'deg');
          el.style.setProperty('--rx', ((0.5 - y / r.height) * 9).toFixed(2) + 'deg');
        }
      });
    },
    { passive: true },
  );

  document.addEventListener('pointerout', (e) => {
    const el = e.target.closest?.(TILT);
    if (el && !el.contains(e.relatedTarget)) {
      el.style.setProperty('--rx', '0deg');
      el.style.setProperty('--ry', '0deg');
    }
  });
}
