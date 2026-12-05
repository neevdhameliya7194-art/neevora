import { useState } from 'react';
import Icon from './Icon.jsx';
import CastButton from './CastButton.jsx';
import { ArtistLink, LikeButton, Spinner } from './common.jsx';
import { useStore } from '../lib/store.js';
import { clock } from '../lib/format.js';
import {
  cycleRepeat, next, player, prev, seek, setVolume, toggleMute, togglePlay, toggleShuffle,
} from '../state/player.js';
import { openNowPlaying, toggleFullscreen, ui } from '../state/ui.js';

export function Controls({ big }) {
  const playing = useStore(player, (s) => s.playing);
  const loading = useStore(player, (s) => s.loading);
  const shuffle = useStore(player, (s) => s.shuffle);
  const repeat = useStore(player, (s) => s.repeat);
  const hasTrack = useStore(player, (s) => s.index >= 0 && s.queue.length > 0);
  const size = big ? 30 : 20;
  return (
    <div className={'controls' + (big ? ' controls--big' : '')}>
      <button
        className={'icon-btn' + (shuffle ? ' on' : '')}
        title={shuffle ? 'Shuffle on' : 'Shuffle off'}
        aria-label="Shuffle"
        aria-pressed={shuffle}
        onClick={toggleShuffle}
      >
        <Icon name="shuffle" size={big ? 24 : 18} />
      </button>
      <button className="icon-btn" title="Previous" aria-label="Previous" onClick={prev} disabled={!hasTrack}>
        <Icon name="prev" size={size} />
      </button>
      <button className="play-btn" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay} disabled={!hasTrack}>
        {loading ? <Spinner size={big ? 26 : 18} /> : <Icon key={playing ? 'pause' : 'play'} name={playing ? 'pause' : 'play'} size={big ? 30 : 20} />}
      </button>
      <button className="icon-btn" title="Next" aria-label="Next" onClick={() => next()} disabled={!hasTrack}>
        <Icon name="next" size={size} />
      </button>
      <button
        className={'icon-btn' + (repeat !== 'off' ? ' on' : '')}
        title={repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat off'}
        aria-label="Repeat"
        onClick={cycleRepeat}
      >
        <Icon name={repeat === 'one' ? 'repeat-one' : 'repeat'} size={big ? 24 : 18} />
      </button>
    </div>
  );
}

export function Progress() {
  const time = useStore(player, (s) => s.time);
  const duration = useStore(player, (s) => s.duration);
  const [drag, setDrag] = useState(null);
  const value = drag ?? time;
  const pct = duration ? Math.min(100, (value / duration) * 100) : 0;
  const commit = () => {
    if (drag != null) {
      seek(drag);
      setDrag(null);
    }
  };
  return (
    <div className="progress">
      <span className="time">{clock(value)}</span>
      <input
        type="range"
        className="range"
        min={0}
        max={duration || 0}
        step="0.1"
        value={Math.min(value, duration || 0)}
        style={{ '--p': pct + '%' }}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onTouchEnd={commit}
        aria-label="Seek"
      />
      <span className="time">{clock(duration)}</span>
    </div>
  );
}

function Volume() {
  const volume = useStore(player, (s) => s.volume);
  const muted = useStore(player, (s) => s.muted);
  const v = muted ? 0 : volume;
  return (
    <div className="volume">
      <button className="icon-btn" aria-label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
        <Icon name={v === 0 ? 'volume-x' : v < 0.5 ? 'volume-low' : 'volume'} size={18} />
      </button>
      <input
        type="range"
        className="range"
        min={0}
        max={1}
        step="0.01"
        value={v}
        style={{ '--p': v * 100 + '%' }}
        onChange={(e) => setVolume(Number(e.target.value))}
        aria-label="Volume"
      />
    </div>
  );
}

export function SourceBadge() {
  const mode = useStore(player, (s) => s.mode);
  const free = useStore(player, (s) => Boolean(s.queue[s.index]?.audius));
  const audius = useStore(player, (s) => s.via === 'audius');
  const kind = useStore(player, (s) => (s.queue[s.index]?.id?.startsWith('up:') ? 'mine' : s.queue[s.index]?.id?.startsWith('pod:') ? 'podcast' : s.queue[s.index]?.community ? 'community' : null));
  if (!mode) return null;
  if (mode === 'own' && kind) {
    return (
      <span className="badge badge--free" title="Keeps playing with the screen off">
        {kind === 'mine' ? 'Your song' : kind === 'podcast' ? 'Podcast' : 'Community'}
      </span>
    );
  }
  if (mode === 'own' && audius) {
    return (
      <span className="badge badge--free" title="Playing the artist's own upload on Audius. Keeps playing with the screen off.">
        Audius
      </span>
    );
  }
  if (mode === 'own' && free) {
    return (
      <span className="badge badge--free" title="A free full song shared by the artist on Audius. Keeps playing with the screen off.">
        Free song
      </span>
    );
  }
  if (mode === 'own') {
    return (
      <span className="badge badge--original" title="A Neevora Original, played in full">
        Original
      </span>
    );
  }
  return mode === 'yt' ? (
    <span className="badge badge--full" title="Full song from YouTube. It plays only while Neevora is on screen.">
      YouTube
    </span>
  ) : (
    <a className="badge" href="#/settings" title="Only a 30-second preview is playing. Click to turn on full songs.">
      Preview
    </a>
  );
}

// Thin progress line shown on phones above the mini player.
function MiniLine() {
  const time = useStore(player, (s) => s.time);
  const duration = useStore(player, (s) => s.duration);
  return <div className="bar-line" style={{ '--p': (duration ? (time / duration) * 100 : 0) + '%' }} />;
}

export default function PlayerBar() {
  const track = useStore(player, (s) => s.queue[s.index]);
  const playing = useStore(player, (s) => s.playing);
  const loading = useStore(player, (s) => s.loading);
  const queueShown = useStore(ui, (s) => s.npTab === 'queue');
  const full = useStore(ui, (s) => s.npFull);
  const sleeping = useStore(player, (s) => Boolean(s.sleepAt));
  const lyricsShown = useStore(ui, (s) => s.npTab === 'lyrics' && (s.npFull || s.npOpen || !s.npCollapsed));

  if (!track) {
    return (
      <footer className="bar bar--empty">
        <Icon name="wave" size={20} />
        Pick any song to start listening
      </footer>
    );
  }

  return (
    <footer className="bar">
      <MiniLine />
      <div className="bar-left" onClick={() => openNowPlaying()}>
        <span className={'bar-disc' + (playing ? ' spinning' : '')}>
          <img key={track.id} className="bar-art" src={track.artwork} alt="" />
        </span>
        <div className="bar-meta" key={track.id}>
          <div className="bar-title">{track.title}</div>
          <div className="bar-artist">
            <ArtistLink track={track} />
          </div>
        </div>
        <LikeButton track={track} />
      </div>
      <div className="bar-center">
        <Controls />
        <Progress />
      </div>
      <div className="bar-right">
        <CastButton />
        {sleeping && (
          <a className="icon-btn on" href="#/settings" aria-label="Sleep timer is on" onClick={() => setTimeout(() => document.getElementById('playback')?.scrollIntoView({ behavior: 'smooth' }), 400)}>
            <Icon name="moon" size={17} />
          </a>
        )}
        <SourceBadge />
        <button
          className={'icon-btn' + (queueShown ? ' on' : '')}
          title="Queue"
          aria-label="Queue"
          aria-pressed={queueShown}
          onClick={() => (queueShown ? ui.set({ npTab: 'playing', npOpen: false }) : openNowPlaying('queue'))}
        >
          <Icon name="queue" size={18} />
        </button>
        <button
          className={'icon-btn' + (lyricsShown ? ' on' : '')}
          aria-label={lyricsShown ? 'Hide lyrics' : 'Lyrics'}
          aria-pressed={lyricsShown}
          onClick={() => (lyricsShown ? ui.set({ npTab: 'playing' }) : openNowPlaying('lyrics'))}
        >
          <Icon name="mic" size={18} />
        </button>
        <Volume />
        <button className={'icon-btn' + (full ? ' on' : '')} aria-label={full ? 'Exit full screen' : 'Full screen'} aria-pressed={full} onClick={toggleFullscreen}>
          <Icon name={full ? 'shrink' : 'fullscreen'} size={18} />
        </button>
      </div>
      <button className="bar-mobile-play play-btn" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
        {loading ? <Spinner size={18} /> : <Icon key={playing ? 'pause' : 'play'} name={playing ? 'pause' : 'play'} size={20} />}
      </button>
    </footer>
  );
}
