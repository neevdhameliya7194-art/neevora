// Karaoke: the song's timed lyrics full screen, for singing along. The line
// being sung is big in the middle and fills word by word; the next line waits
// underneath. Opened from the Karaoke chip above timed lyrics (Lyrics.jsx).
// It stays open across songs until closed (✕, Back or Esc): while the next
// song's lyrics load it says so, and a song without timed lyrics says that.
import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { OnTop } from './Modal.jsx';
import { useStore } from '../lib/store.js';
import { lineAt } from '../lib/lrc.js';
import { IS_ANDROID } from '../lib/server.js';
import { Pip } from '../lib/native.js';
import { player, togglePlay } from '../state/player.js';
import { clock } from '../state/lyrics.js';
import '../karaoke.css';

// The screen stays on while singing: natively in the Android app (the
// WebView has no wake lock), with the browser's wake lock elsewhere.
function useKeepScreenOn() {
  useEffect(() => {
    if (IS_ANDROID) {
      Pip?.keepScreenOn({ on: true }).catch(() => {});
      return () => {
        Pip?.keepScreenOn({ on: false }).catch(() => {});
      };
    }
    let lock = null;
    let alive = true;
    const get = () => {
      if (lock && !lock.released) return;
      navigator.wakeLock
        ?.request('screen')
        .then((l) => {
          if (!alive) return l.release().catch(() => {});
          if (lock && !lock.released) lock.release().catch(() => {});
          lock = l;
        })
        .catch(() => {});
    };
    get();
    const again = () => document.visibilityState === 'visible' && get();
    document.addEventListener('visibilitychange', again);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', again);
      lock?.release().catch(() => {});
    };
  }, []);
}

// lines: the song's timed lines, or null (still finding them, or none).
export default function Karaoke({ lines, waiting = false, offset = 0, track, onClose }) {
  const playing = useStore(player, (s) => s.playing);
  const [i, setI] = useState(-1);
  const now = useRef(null);
  useKeepScreenOn();

  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape') return;
      // Only the karaoke closes (not full-screen Now Playing behind it too).
      e.stopImmediatePropagation();
      e.preventDefault();
      onClose();
    };
    // Capture: runs before the app's own Esc handling.
    window.addEventListener('keydown', key, true);
    document.documentElement.classList.add('modal-open');
    return () => {
      window.removeEventListener('keydown', key, true);
      if (!document.querySelector('.dialog')) document.documentElement.classList.remove('modal-open');
    };
  }, [onClose]);

  // A new song: start from its beginning.
  useEffect(() => setI(-1), [lines]);

  // Every frame: which line is being sung, and how far into each word.
  useEffect(() => {
    if (!lines) return;
    let raf;
    let current = -2;
    const frame = () => {
      const t = clock() + offset;
      const k = lineAt(lines, t);
      if (k !== current) {
        current = k;
        setI(k);
      }
      const line = lines[k];
      const el = now.current;
      // Only once the new line is on screen (no flash of the old line's words).
      if (el && el.dataset.i === String(k) && line && !line.gap) {
        const spans = el.children;
        for (let w = 0; w < line.words.length && w < spans.length; w++) {
          const word = line.words[w];
          const fill = t <= word.t ? 0 : t >= word.end ? 1 : (t - word.t) / (word.end - word.t);
          spans[w].style.setProperty('--k', fill.toFixed(3));
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [lines, offset]);

  const line = lines?.[i];
  // The next line with words (skipping instrumental breaks).
  const next = lines ? lines.slice(Math.max(0, i + 1)).find((l) => !l.gap) : null;
  const before = i < 0 || !line;
  const gap = line?.gap;
  const long = line && !gap && line.words.length > 12;

  let stage;
  if (!lines) {
    stage = (
      <p key="none" className="karaoke-next karaoke-note">
        {waiting ? 'Finding this song’s lyrics…' : 'This song has no timed lyrics. The next one may.'}
      </p>
    );
  } else {
    stage = (
      <>
        {before || gap ? (
          <p key={'wait' + i} className="karaoke-now karaoke-wait">
            ♪ ♪ ♪
          </p>
        ) : (
          <p key={i} data-i={i} className={'karaoke-now' + (long ? ' is-long' : '')} ref={now}>
            {line.words.map((w, k) => (
              <span key={k} className="karaoke-word">
                {w.text}{' '}
              </span>
            ))}
          </p>
        )}
        {next && (
          <p key={'n' + next.t} className="karaoke-next">
            {next.text || next.words.map((w) => w.text).join(' ')}
          </p>
        )}
      </>
    );
  }

  return (
    <OnTop>
      <div className="karaoke" role="dialog" aria-modal="true" aria-label="Karaoke">
        {track?.artwork && <div className="karaoke-bg" style={{ backgroundImage: `url("${track.artwork}")` }} aria-hidden="true" />}
        <div className="karaoke-top">
          <span className="karaoke-song">
            <b>{track?.title}</b>
            <small>{track?.artist}</small>
          </span>
          <button type="button" className="icon-btn karaoke-close" aria-label="Close karaoke" title="Close" onClick={onClose}>
            <Icon name="close" size={24} />
          </button>
        </div>
        <div className="karaoke-stage" aria-live="off">
          {stage}
        </div>
        <div className="karaoke-bottom">
          <button type="button" className="karaoke-play" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
            <Icon name={playing ? 'pause' : 'play'} size={30} />
          </button>
        </div>
      </div>
    </OnTop>
  );
}
