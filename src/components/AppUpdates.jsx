// Settings → App updates (Android app), "Get the Android app" (website), and
// "Add to Home Screen" (website on an iPad or iPhone).
import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { Spinner } from './common.jsx';
import { ReleaseNotes } from './WhatsNew.jsx';
import { useStore } from '../lib/store.js';
import { IS_IOS } from '../lib/server.js';
import { reminders, setReminders } from '../state/engage.js';

// An iPad (which says it's a Mac, but has a touch screen), iPhone or iPod.
const APPLE_DEVICE =
  typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const STANDALONE = typeof matchMedia !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);
import {
  allowInstalls, allowWebNotifications, apkUrl, canUpdateInApp, checkForUpdates, CURRENT, label, loadChangelog, startUpdate, updates, webNotifySupported,
} from '../state/updates.js';

function useChangelog() {
  const [list, setList] = useState(null);
  useEffect(() => {
    let alive = true;
    loadChangelog().then((l) => alive && setList(l));
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

// Website: "Tell me when Neevora updates" (browser notifications).
function WebNotifyRow() {
  const [perm, setPerm] = useState(() => (webNotifySupported ? Notification.permission : 'unsupported'));
  if (perm === 'unsupported') return null;
  return (
    <div className="set-row">
      <div className="set-text">
        <span className="set-title">Update notifications</span>
        <span className="set-hint">
          {perm === 'granted'
            ? "On: you'll get a notification on this computer when Neevora gets new features, while Neevora is open."
            : perm === 'denied'
              ? 'Blocked in this browser. Allow notifications for this site in your browser settings to turn them on.'
              : 'Get a notification on this computer when Neevora gets new features.'}
        </span>
      </div>
      {perm === 'default' && (
        <button className="btn" onClick={async () => setPerm(await allowWebNotifications())}>
          <Icon name="check" size={16} /> Turn on
        </button>
      )}
    </div>
  );
}

// Wrapped (once a week) and new-feature reminders: website and Android.
function RemindersRow() {
  const on = useStore(reminders, (s) => s.on);
  return (
    <div className="set-row">
      <div className="set-text">
        <span className="set-title">Wrapped & new feature reminders</span>
        <span className="set-hint">A notification once a week when your Wrapped is ready, and now and then when Neevora gets a new feature.</span>
      </div>
      <label className="toggle" title="Wrapped & new feature reminders">
        <input type="checkbox" checked={on} onChange={(e) => setReminders(e.target.checked)} aria-label="Wrapped & new feature reminders" />
        <span className="toggle-track" />
      </label>
    </div>
  );
}

const mb = (bytes) => (bytes ? (bytes / 1048576).toFixed(1) + ' MB' : '');
const when = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');

export function DownloadProgress({ download, compact }) {
  if (!download) return null;
  const { state, percent = 0, error } = download;
  if (state === 'failed') return <p className="update-error">{error || 'The download failed. Try again.'}</p>;
  if (state === 'needs-permission')
    return (
      <div className="update-permission">
        <p className="muted small">Android needs your OK once so Neevora can install its own updates.</p>
        <button className="btn btn--accent" onClick={allowInstalls}>
          <Icon name="settings" size={16} /> Allow Neevora to install updates
        </button>
        {!compact && <p className="muted small">Turn on "Allow from this source", then come back. The update installs right away.</p>}
      </div>
    );
  return (
    <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="update-bar">
        <span style={{ width: Math.max(4, percent) + '%' }} />
      </div>
      <span className="muted small">
        {state === 'installing' ? 'Opening the installer… tap Update' : state === 'downloaded' ? 'Downloaded' : `Downloading… ${percent}%`}
      </span>
    </div>
  );
}

function WebChangelog() {
  const list = useChangelog();
  if (!list?.length) return null;
  return (
    <>
      <h3 className="release-head">What's new</h3>
      <ReleaseNotes list={list} />
    </>
  );
}

export default function AppUpdates() {
  const u = useStore(updates, (s) => s);
  const changelog = useChangelog();

  // The iPhone / iPad app: updated by reinstalling, nothing to do here.
  if (IS_IOS) return null;

  // Website on an iPad or iPhone: install it from Safari (free, no App Store needed).
  if (!canUpdateInApp && APPLE_DEVICE) {
    return (
      <section className="panel" id="updates" data-search="update version new download app whats new">
        <h2>Neevora on your iPad or iPhone</h2>
        <div className="set-row">
          <div className="set-text">
            <span className="set-title">{STANDALONE ? 'Installed on your Home Screen' : 'Add it to your Home Screen'}</span>
            <span className="set-hint">
              {STANDALONE
                ? 'You opened Neevora from its icon, so it runs full screen like an app and is always the newest version.'
                : 'In Safari, tap the Share button (the square with an arrow), then “Add to Home Screen”. Neevora then opens full screen from its own icon, like an app, and is always up to date.'}
            </span>
          </div>
        </div>
        <WebChangelog />
      </section>
    );
  }

  // Website: offer the Android app instead.
  if (!canUpdateInApp) {
    if (!apkUrl) return null;
    return (
      <section className="panel" id="updates" data-search="update version new download app whats new">
        <h2>Neevora for Android</h2>
        <div className="set-row">
          <div className="set-text">
            <span className="set-title">Get the app</span>
            <span className="set-hint">Install Neevora on your Android phone. It updates itself from inside the app.</span>
          </div>
          <a className="btn btn--accent" href={apkUrl} download>
            <Icon name="download" size={16} /> Download APK
          </a>
        </div>
        <WebNotifyRow />
        <RemindersRow />
        <WebChangelog />
      </section>
    );
  }

  const busy = u.download && ['downloading', 'downloaded', 'installing'].includes(u.download.state);
  return (
    <section className="panel" id="updates" data-search="update version new download app whats new">
      <h2>App updates</h2>
      <div className="set-row">
        <div className="set-text">
          <span className="set-title">Neevora {label(CURRENT)}</span>
          <span className="set-hint">
            {u.status === 'checking' && 'Checking for updates…'}
            {u.status === 'latest' && `You have the latest version. Checked at ${when(u.checkedAt)}.`}
            {u.status === 'available' && `A new version is ready: Neevora ${u.latest.label || label(u.latest.version)}.`}
            {u.status === 'error' && "Couldn't check for updates. Check your connection."}
            {u.status === 'idle' && 'Neevora checks for updates when it opens.'}
          </span>
        </div>
        <button className="btn" onClick={checkForUpdates} disabled={u.status === 'checking' || busy}>
          {u.status === 'checking' ? <Spinner size={16} /> : <Icon name="repeat" size={16} />} Check for updates
        </button>
      </div>

      <RemindersRow />

      {u.status === 'available' && (
        <div className="update-card">
          <div className="update-head">
            <img src="/logo.png" alt="" width="44" height="44" />
            <div>
              <b>Neevora {u.latest.label || label(u.latest.version)}</b>
              <span className="muted small">
                {mb(u.latest.size)}
                {u.latest.date ? ' · ' + new Date(u.latest.date).toLocaleDateString() : ''}
              </span>
            </div>
          </div>
          {u.latest.notes && <p className="update-notes">{u.latest.notes}</p>}
          {!u.download || u.download.state === 'failed' ? (
            <button className="btn btn--accent" onClick={startUpdate}>
              <Icon name="download" size={16} /> Download &amp; install
            </button>
          ) : null}
          <DownloadProgress download={u.download} />
        </div>
      )}
      {changelog?.length > 0 && (
        <>
          <h3 className="release-head">What's new</h3>
          <ReleaseNotes list={changelog} />
        </>
      )}
    </section>
  );
}
