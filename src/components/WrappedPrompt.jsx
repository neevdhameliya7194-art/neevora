// "Your Wrapped is here": once in December (your year so far) and once in
// January (your whole year, complete), a pop-up that opens the year's story.
// Only when there's enough real listening on this device to make one.
import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { makeRecap, markWrappedSeen, periods, wrappedSeen, wrappedSeason } from '../state/recap.js';
import { Updater } from '../state/updates.js';

const MIN_PLAYS = 10;

// The year's Wrapped, if there's enough music in it.
function wrappedNow(now = new Date()) {
  const p = periods(now).find((x) => x.id === 'wrapped' || x.alias === 'wrapped');
  if (!p) return null;
  const r = makeRecap(p);
  return r.plays >= MIN_PLAYS ? { p, r } : null;
}

export default function WrappedPrompt({ ready }) {
  const [show, setShow] = useState(null);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      const w = wrappedNow();
      // Android: the Wrapped notification (WrappedReminder.java) is only sent
      // when this phone has a Wrapped to show.
      Updater?.setWrappedReady?.({ ready: Boolean(w) }).catch(() => {});
      if (!w || !wrappedSeason() || wrappedSeen() || location.hash.startsWith('#/recap')) return;
      setShow({ ...w, full: new Date().getMonth() === 0 });
    }, 6000); // after the opening animation and the first song
    return () => clearTimeout(t);
  }, [ready]);
  if (!show) return null;
  const done = () => {
    markWrappedSeen();
    setShow(null);
  };
  return (
    <Modal onClose={done} label={`Neevora Wrapped ${show.p.title}`} className="wrapped-prompt">
      <div className="wrapped-prompt-art" aria-hidden="true">
        <span>{show.p.title}</span>
      </div>
      <p className="wrapped-prompt-eyebrow">Neevora Wrapped</p>
      <h2>{show.full ? `Your ${show.p.title} in music is ready` : `Your ${show.p.title} Wrapped is here`}</h2>
      <p className="muted">
        {show.r.minutes.toLocaleString('en-IN')} minutes, {show.r.songs.toLocaleString('en-IN')} songs, your top artists and your listening personality.
      </p>
      <div className="wrapped-prompt-actions">
        <button className="btn" onClick={done}>
          Later
        </button>
        <button
          className="btn btn--accent"
          onClick={() => {
            done();
            location.hash = '#/recap?p=wrapped&play=1';
          }}
        >
          <Icon name="play" size={18} /> Play my Wrapped
        </button>
      </div>
    </Modal>
  );
}
