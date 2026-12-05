import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { IS_APP, IS_HOSTED } from '../lib/server.js';
import { useStore } from '../lib/store.js';
import { canUpdateInApp, CURRENT, label, latestNotes, notifyWebUpdate, skipUpdate, startUpdate, updates } from '../state/updates.js';
import { DownloadProgress } from './AppUpdates.jsx';

// Swipe the banner left, right or up to put it away (once read).
function useSwipeAway(onAway) {
  const ref = useRef(null);
  const [out, setOut] = useState(null); // 'left' | 'right' | 'up'
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let x0 = 0;
    let y0 = 0;
    let id = null;
    let dx = 0;
    let dy = 0;
    const down = (e) => {
      if (e.target.closest('button, a')) return;
      id = e.pointerId;
      x0 = e.clientX;
      y0 = e.clientY;
      dx = dy = 0;
      el.classList.add('swiping');
      el.setPointerCapture?.(e.pointerId);
    };
    const move = (e) => {
      if (e.pointerId !== id) return;
      dx = e.clientX - x0;
      dy = Math.min(0, e.clientY - y0);
      const far = Math.max(Math.abs(dx), Math.abs(dy));
      el.style.transform = `translate(calc(-50% + ${dx}px), ${dy}px)`;
      el.style.opacity = String(Math.max(0.2, 1 - far / 260));
    };
    const up = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      el.classList.remove('swiping');
      el.style.transform = '';
      el.style.opacity = '';
      if (Math.abs(dx) > 80) setOut(dx < 0 ? 'left' : 'right');
      else if (dy < -40) setOut('up');
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  });
  useEffect(() => {
    if (!out) return;
    const t = setTimeout(onAway, 320);
    return () => clearTimeout(t);
  }, [out]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ref, className: out ? ` update-banner--gone-${out}` : '' };
}

// Android app: "Neevora vX is available" with what's new, Update / Later.
function AppUpdateBanner() {
  const u = useStore(updates, (s) => s);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const swipe = useSwipeAway(skipUpdate);
  if (u.status !== 'available' || (u.skipped === u.latest?.version && !u.download)) return null;
  if (hash.startsWith('#/settings')) return null; // the Settings page shows it already
  return (
    <div className={'update-banner' + swipe.className} role="status" ref={swipe.ref}>
      <span className="update-grip" aria-hidden="true" />
      <div className="update-banner-row">
        <Icon name="download" size={18} />
        <div className="update-banner-text">
          <b>Neevora {u.latest.label || label(u.latest.version)} is available</b>
          {u.latest.notes && <span>{u.latest.notes}</span>}
        </div>
      </div>
      {!u.download || u.download.state === 'failed' ? (
        <div className="update-banner-actions">
          <button className="btn btn--accent" onClick={startUpdate}>
            Update
          </button>
          <button className="btn" onClick={skipUpdate}>
            Later
          </button>
        </div>
      ) : (
        <DownloadProgress download={u.download} compact />
      )}
    </div>
  );
}

// Tabs left open keep running the version they loaded. This notices when
// Neevora has been updated on the server and offers a one-click refresh.
export default function UpdateBanner() {
  if (canUpdateInApp) return <AppUpdateBanner />;
  return <WebUpdateBanner />;
}

function WebUpdateBanner() {
  const [stale, setStale] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [notes, setNotes] = useState(null);
  const swipe = useSwipeAway(() => setHidden(true));

  useEffect(() => {
    if (IS_APP && !IS_HOSTED) return; // the app carries its own screens; a refresh wouldn't change them
    let first = null;
    // The website on the cloud: compare with the newest published version.
    const version = IS_HOSTED
      ? () => fetch('/app/version.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json()).then((v) => ({ version: v.version }))
      : () => api.config();
    if (IS_HOSTED) first = CURRENT;
    const check = () =>
      version()
        .then(async (c) => {
          if (!c.version || c.version === 'dev') return;
          if (first === null) first = c.version;
          else if (c.version !== first) {
            const latest = await latestNotes();
            setNotes(latest);
            setStale(true);
            notifyWebUpdate(latest); // a browser notification, if allowed
          }
        })
        .catch(() => {});
    check();
    const id = setInterval(check, 3 * 60 * 1000);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!stale || hidden) return null;
  return (
    <div className={'update-banner' + swipe.className} role="status" ref={swipe.ref}>
      <span className="update-grip" aria-hidden="true" />
      <div className="update-banner-row">
        <Icon name="wave" size={18} />
        <div className="update-banner-text">
          <b>Neevora has been updated{notes?.label ? ` to ${notes.label}` : ''}</b>
          <span>{notes?.notes || 'New features and fixes are ready.'}</span>
        </div>
      </div>
      <div className="update-banner-actions">
        <button className="btn btn--accent" onClick={() => location.reload()}>
          Refresh
        </button>
        <button className="btn" onClick={() => setHidden(true)}>
          Later
        </button>
      </div>
    </div>
  );
}
