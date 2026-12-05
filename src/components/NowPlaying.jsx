import { useEffect, useRef } from 'react';
import Icon from './Icon.jsx';
import CastButton, { CastNote } from './CastButton.jsx';
import { ArtistLink, Bars, LikeButton, Link } from './common.jsx';
import { Controls, Progress, SourceBadge } from './PlayerBar.jsx';
import Lyrics, { LyricsPreview } from './Lyrics.jsx';
import { useStore } from '../lib/store.js';
import { ms } from '../lib/format.js';
import { config } from '../state/settings.js';
import { attachYouTubeHost, clearUpNext, jumpTo, player, removeFromQueue } from '../state/player.js';
import { closeNowPlaying, openNowPlaying, toggleFullscreen, ui } from '../state/ui.js';
import { IS_ANDROID, IS_NATIVE } from '../lib/server.js';
import { QueueDoctor, openWhy } from './Smart.jsx';

function PlayingInfo({ track }) {
  const mode = useStore(player, (s) => s.mode);
  const notice = useStore(player, (s) => s.notice);
  const match = useStore(player, (s) => (s.via === 'audius' ? s.match : null));
  const youtube = useStore(config, (s) => s.youtube);
  const upNext = useStore(player, (s) => s.queue[s.index + 1]);

  return (
    <div className="np-info">
      <div className="np-title-row" key={track.id}>
        <div className="np-titles">
          <h2>{track.title}</h2>
          <div className="np-artist">
            <ArtistLink track={track} />
          </div>
        </div>
        {track.why?.length > 0 && (
          <button className="icon-btn why-btn" title="Why this song?" aria-label="Why this song?" onClick={() => openWhy(track)}>
            <span aria-hidden="true">?</span>
          </button>
        )}
        <LikeButton track={track} size={22} />
      </div>

      <div className="np-controls">
        <Progress />
        <Controls big />
      </div>

      <CastNote />
      {notice && <p className="np-notice">{notice}</p>}

      <LyricsPreview />

      <div className="np-card">
        <div className="np-card-row">
          <SourceBadge />
          <span className="muted">
            {match
              ? 'Full song from the artist on Audius · keeps playing with the screen off'
              : mode === 'yt'
              ? IS_NATIVE
                ? IS_ANDROID
                  ? 'Full song from YouTube · plays while Neevora is on screen or in its small window'
                  : 'Full song from YouTube · plays while Neevora is on screen'
                : 'Full song streamed by YouTube'
              : mode === 'own' && track.audius
                ? 'Free full song, shared by the artist on Audius'
                : mode === 'own' && track.id?.startsWith('up:')
                ? 'Your song, played from this device'
                : mode === 'own' && track.community
                ? 'From a community library, shared by the artist'
                : mode === 'own' && track.id?.startsWith('pod:')
                ? 'Podcast episode · keeps playing with the screen off'
                : mode === 'own'
                ? 'Neevora Original, played in full'
                : mode === 'preview'
                ? '30-second preview from Apple Music'
                : 'Ready to play'}
          </span>
        </div>
        {mode === 'own' && track.community && (
          <a className="link-accent" href={'#/community/' + track.community}>
            Open “{track.album}” →
          </a>
        )}
        {match?.link && (
          <a className="link-accent" href={match.link} target="_blank" rel="noreferrer">
            {match.artist} on Audius →
          </a>
        )}
        {mode === 'own' && track.audius && track.link && (
          <a className="link-accent" href={track.link} target="_blank" rel="noreferrer">
            {track.artist} on Audius →
          </a>
        )}
        {mode === 'preview' && !youtube && (
          <a className="link-accent" href="#/settings">
            Turn on full-length songs →
          </a>
        )}
      </div>

      {track.albumId && (
        <Link to={'/album/' + track.albumId} className="np-card np-album">
          <img src={track.artwork} alt="" />
          <span>
            <small>From the album</small>
            <b>{track.album}</b>
            <small>
              {track.year}
              {track.genre ? ' · ' + track.genre : ''}
            </small>
          </span>
        </Link>
      )}

      {upNext && (
        <button className="np-card np-next" onClick={() => openNowPlaying('queue')}>
          <small>Next up</small>
          <span className="np-next-row">
            <img src={upNext.artwork} alt="" />
            <span>
              <b>{upNext.title}</b>
              <small>{upNext.artist}</small>
            </span>
          </span>
        </button>
      )}
    </div>
  );
}

function QueueList() {
  const queue = useStore(player, (s) => s.queue);
  const index = useStore(player, (s) => s.index);
  const playing = useStore(player, (s) => s.playing);
  const current = queue[index];
  const upcoming = queue.slice(index + 1, index + 101);

  if (!current) return <p className="muted pad">Your queue is empty. Play something!</p>;
  return (
    <div className="queue">
      <h3>Now playing</h3>
      <div className="q-row is-current">
        <img src={current.artwork} alt="" />
        <span className="q-text">
          <b>{current.title}</b>
          <small>{current.artist}</small>
        </span>
        {playing && <Bars />}
      </div>
      <QueueDoctor />
      <div className="q-head">
        <h3>Next up</h3>
        {upcoming.length > 0 && (
          <button className="link-btn" onClick={clearUpNext}>
            Clear
          </button>
        )}
      </div>
      {upcoming.length === 0 && <p className="muted">Nothing queued. When the queue ends, Neevora keeps playing more from the same artist.</p>}
      {upcoming.map((t, k) => {
        const i = index + 1 + k;
        return (
          <div key={t.id + ':' + i} className="q-row" onClick={() => jumpTo(i)}>
            <img src={t.artwork} alt="" loading="lazy" />
            <span className="q-text">
              <b>{t.title}</b>
              <small>{t.artist}</small>
            </span>
            <span className="q-dur">{ms(t.duration)}</span>
            <button
              className="icon-btn"
              aria-label={`Remove ${t.title} from queue`}
              onClick={(e) => {
                e.stopPropagation();
                removeFromQueue(i);
              }}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- The floating mini video (phones/tablets) ----------
   YouTube's player can't be smaller than 200x200, so instead the listener can
   drag it (by its handle) to any corner; Neevora remembers the corner. */
const CORNER_KEY = 'neevora.miniCorner';
const CORNERS = ['br', 'bl', 'tr', 'tl'];
function savedCorner() {
  try {
    const c = localStorage.getItem(CORNER_KEY);
    return CORNERS.includes(c) ? c : 'br';
  } catch {
    return 'br';
  }
}
function setCorner(c) {
  document.documentElement.dataset.mini = c;
  try {
    localStorage.setItem(CORNER_KEY, c);
  } catch {
    /* private mode */
  }
}
if (typeof document !== 'undefined') document.documentElement.dataset.mini = savedCorner();

function MiniGrip({ boxRef }) {
  const start = (e) => {
    const box = boxRef.current;
    if (!box) return;
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const y0 = e.clientY;
    box.classList.add('np-dragging');
    const move = (ev) => {
      box.style.transform = `translate(${ev.clientX - x0}px, ${ev.clientY - y0}px)`;
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      // Snap to the nearest corner.
      const r = box.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const corner = (cy < window.innerHeight / 2 ? 't' : 'b') + (cx < window.innerWidth / 2 ? 'l' : 'r');
      box.classList.remove('np-dragging');
      box.style.transform = '';
      setCorner(corner);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  return (
    <div className="np-grip" onPointerDown={start} title="Drag to move" aria-hidden="true">
      <span />
    </div>
  );
}

export default function NowPlaying() {
  const hostRef = useRef(null);
  const boxRef = useRef(null);
  useEffect(() => attachYouTubeHost(hostRef.current), []);

  const track = useStore(player, (s) => s.queue[s.index]);
  const mode = useStore(player, (s) => s.mode);
  const open = useStore(ui, (s) => s.npOpen);
  const tab = useStore(ui, (s) => s.npTab);

  const full = useStore(ui, (s) => s.npFull);
  const playing = useStore(player, (s) => s.playing);
  // While the mini video floats over the page, give pages room to scroll past it.
  useEffect(() => {
    document.documentElement.classList.toggle('mini-video', mode === 'yt' && !open);
  }, [mode, open]);
  const cls = ['np', open && 'np--open', full && 'np--full', mode === 'yt' && 'np--yt', !track && 'np--empty', playing && 'np--playing'].filter(Boolean).join(' ');

  return (
    <aside className={cls} aria-label="Now playing" ref={boxRef}>
      <div className="np-head">
        <button className="icon-btn np-close" aria-label="Hide now playing" title="Hide now playing" onClick={closeNowPlaying}>
          <Icon name="chevron-down" size={24} />
        </button>
        <span className="np-head-title">Now playing</span>
        {track && <CastButton size={18} />}
        {track && (
          <button
            className="icon-btn np-full-btn"
            aria-label={full ? 'Exit full screen' : 'Full screen'}
            aria-pressed={full}
            onClick={toggleFullscreen}
          >
            <Icon name={full ? 'shrink' : 'fullscreen'} size={18} />
          </button>
        )}
      </div>

      {/* The YouTube player must stay visible while it plays (YouTube's rules),
          so this box is always on screen: in the side panel on wide screens,
          and as a small floating window on phones. */}
      <div className="np-media">
        <div className="np-yt" ref={hostRef} />
        {mode !== 'yt' &&
          (track ? (
            <img key={track.id} className="np-art" src={track.artwork} alt="" />
          ) : (
            <div className="np-placeholder">
              <Icon name="wave" size={44} />
              <span>Nothing playing yet</span>
            </div>
          ))}
        <button className="np-expand" aria-label="Open now playing" onClick={() => openNowPlaying()}>
          <Icon name="expand" size={14} />
        </button>
        <MiniGrip boxRef={boxRef} />
      </div>

      <div className="np-tabs" role="tablist" style={{ '--tab': ['playing', 'lyrics', 'queue'].indexOf(tab) }}>
        <button role="tab" aria-selected={tab === 'playing'} className={tab === 'playing' ? 'on' : ''} onClick={() => ui.set({ npTab: 'playing' })}>
          Playing
        </button>
        <button role="tab" aria-selected={tab === 'lyrics'} className={tab === 'lyrics' ? 'on' : ''} onClick={() => ui.set({ npTab: 'lyrics' })}>
          Lyrics
        </button>
        <button role="tab" aria-selected={tab === 'queue'} className={tab === 'queue' ? 'on' : ''} onClick={() => ui.set({ npTab: 'queue' })}>
          Up next
        </button>
      </div>

      <div key={tab} className={'np-scroll' + (tab === 'lyrics' ? ' np-scroll--lyrics' : '')}>
        {tab === 'queue' ? (
          <QueueList />
        ) : tab === 'lyrics' ? (
          <Lyrics big={full} />
        ) : track ? (
          <PlayingInfo track={track} />
        ) : (
          <p className="muted pad">Search for a song or pick one from the charts.</p>
        )}
      </div>
      {/* Controls stay reachable while reading lyrics in full screen */}
      {full && tab !== 'playing' && (
        <div className="np-full-controls">
          <Progress />
          <Controls big />
        </div>
      )}
    </aside>
  );
}
