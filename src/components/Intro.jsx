// Opening animation: the app icon melts into Neevora's glowing ribbon N, a soft
// halo and one slow sweep of light pass over it, then the name settles in.
// Android app: the full intro (logo, glow, name, tagline) every time the app
// starts fresh, e.g. after it was cleared from Recents. Coming back to an app
// that's still open doesn't replay it.
// Website: the full intro on the first visit, a short one after that.
// Tap to skip. Off when animations are switched off.
import { useEffect, useRef, useState } from 'react';
import { IS_NATIVE } from '../lib/server.js';

const SEEN = 'neevora.intro-seen';
const reducedMotion = () =>
  document.documentElement.classList.contains('no-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;

function firstTime() {
  try {
    return !localStorage.getItem(SEEN);
  } catch {
    return false;
  }
}

export default function Intro() {
  // Light effects (older, low-memory phones): just the icon, then a quick fade.
  const [mode] = useState(() =>
    reducedMotion() ? 'none' : document.documentElement.classList.contains('lite') ? 'lite' : IS_NATIVE || firstTime() ? 'full' : 'quick',
  );
  const [playing, setPlaying] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(mode === 'none');
  const logo = useRef(null);

  // The animation waits (paused, on its first picture) until the logo is ready
  // and the screen has really drawn it. A phone starting up can be busy for a
  // moment; this way the whole intro is seen, from its first frame.
  useEffect(() => {
    if (mode === 'none') return;
    try {
      localStorage.setItem(SEEN, '1');
    } catch {
      /* private mode */
    }
    let alive = true;
    const timers = [];
    const start = () => {
      if (!alive) return;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (!alive) return;
          setPlaying(true);
          const leaveAt = mode === 'full' ? 3400 : mode === 'lite' ? 450 : 750;
          timers.push(setTimeout(() => setLeaving(true), leaveAt));
          timers.push(setTimeout(() => setGone(true), leaveAt + (mode === 'lite' ? 220 : 760)));
        }),
      );
    };
    // The icon and the N (and its glow) must all be ready before the first frame.
    const imgs = [...(logo.current?.closest('.intro')?.querySelectorAll('img') || [])];
    const ready = Promise.all(imgs.map((img) => (img.decode ? img.decode().catch(() => {}) : null)));
    // Then wait until the phone has finished drawing the app behind (it's busy
    // for a moment right after starting), so no frame of the intro is dropped.
    const whenIdle = () =>
      new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 1000 }) : setTimeout(r, 300)));
    // Never wait more than a second for the logo.
    Promise.race([ready, new Promise((r) => setTimeout(r, 1000))])
      .then(whenIdle)
      .then(start);
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
    };
  }, [mode]);

  if (gone) return null;
  const skip = () => {
    setLeaving(true);
    setTimeout(() => setGone(true), 420);
  };
  return (
    <div className={`intro intro--${mode}${playing ? '' : ' intro--hold'}${leaving ? ' intro--out' : ''}`} onClick={skip} aria-hidden="true">
      <div className="intro-glow" />
      {mode === 'full' && <span className="intro-halo" />}
      <div className="intro-mark">
        <img ref={logo} className="intro-tile" src="/icon-512.png" alt="" width="168" height="168" />
        <div className="intro-n">
          <img className="intro-n-glow" src="/logo-mark.png" alt="" />
          <img src="/logo-mark.png" alt="" />
          <span className="intro-shine" />
        </div>
      </div>
      {mode === 'full' && (
        <>
          <div className="intro-word">
            <span>Neevora</span>
          </div>
          <div className="intro-tag">
            <i />
            <b>Music Beyond Listening</b>
            <i />
          </div>
        </>
      )}
    </div>
  );
}
