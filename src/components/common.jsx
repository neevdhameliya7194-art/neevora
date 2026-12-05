import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { hue } from '../lib/format.js';
import { library, likedSel, toggleLike } from '../state/library.js';
import { toast } from '../state/ui.js';

// "1.0.0" → "v1", "1.2.0" → "v1.2"
export const VERSION_LABEL = 'v' + __NEEVORA_VERSION__.replace(/(\.0)+$/, '');

export function Logo({ compact }) {
  return (
    <a className="logo" href="#/" aria-label={`Neevora home, version ${VERSION_LABEL.slice(1)}`}>
      <img className="logo-mark" src="/logo.png" width="36" height="36" alt="" />
      {!compact && <span className="logo-word">Neevora</span>}
      <span className="logo-version" title={`Neevora version ${__NEEVORA_VERSION__}`}>
        {VERSION_LABEL}
      </span>
    </a>
  );
}

export function Link({ to, children, className = '', ...rest }) {
  return (
    <a href={'#' + to} className={className} onClick={(e) => e.stopPropagation()} {...rest}>
      {children}
    </a>
  );
}

export function ArtistLink({ track }) {
  if (!track.artistId) return <span>{track.artist}</span>;
  return (
    <Link to={'/artist/' + track.artistId} className="link-muted">
      {track.artist}
    </Link>
  );
}

export function LikeButton({ track, size = 18 }) {
  const liked = useStore(library, likedSel(track.id));
  const [pop, setPop] = useState(0);
  return (
    <button
      className={'icon-btn like' + (liked ? ' on' : '') + (pop && liked ? ' pop' : '')}
      title={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
      aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
      aria-pressed={liked}
      onClick={(e) => {
        e.stopPropagation();
        setPop((n) => n + 1);
        toast(toggleLike(track) ? 'Added to Liked Songs' : 'Removed from Liked Songs');
      }}
    >
      <Icon name={liked ? 'heart-fill' : 'heart'} size={size} />
    </button>
  );
}

export function Explicit() {
  return (
    <span className="explicit" title="Explicit">
      E
    </span>
  );
}

export function Spinner({ size = 20 }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-label="Loading" />;
}

export function Bars() {
  return (
    <span className="bars" aria-label="Now playing">
      <i />
      <i />
      <i />
    </span>
  );
}

export function Avatar({ name, size = 160 }) {
  const h = hue(name);
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <div
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: typeof size === 'number' ? size * 0.34 : undefined,
        background: `linear-gradient(135deg, hsl(${h} 70% 45%), hsl(${(h + 50) % 360} 75% 35%))`,
      }}
    >
      {initials}
    </div>
  );
}

// Artist photos (from Deezer, via the server), remembered for the session.
const photoCache = new Map();
export function useArtistPhoto(name, known) {
  const [photo, setPhoto] = useState(() => known || photoCache.get(name) || null);
  useEffect(() => {
    if (known || !name) return;
    if (photoCache.has(name)) return setPhoto(photoCache.get(name));
    let alive = true;
    let timer;
    const tryLoad = (attempt) =>
      api.artistInfo(name).then(
        (r) => {
          photoCache.set(name, r.photo || null);
          if (alive) setPhoto(r.photo || null);
        },
        // A failed lookup isn't remembered: try again shortly.
        () => {
          if (alive && attempt < 3) timer = setTimeout(() => tryLoad(attempt + 1), 2500 * attempt);
        },
      );
    tryLoad(1);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [name, known]);
  return known || photo;
}

// "Monali Thakur, Arijit Singh" -> ["Monali Thakur", "Arijit Singh"]
export const splitCollab = (name = '') =>
  name
    .split(/\s*,\s*|\s+&\s+|\s+x\s+|\s+feat\.?\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);

// Round artist photo; initials until (or unless) a photo is found.
// Collaborations ("A, B" or "A & B") without a photo of their own show each
// artist's photo side by side, so it's clear who is in it.
export function ArtistPhoto({ name, photo, size = 160 }) {
  const src = useArtistPhoto(name, photo);
  const parts = splitCollab(name);
  if (src) return <img className="artist-photo" src={src} alt="" loading="lazy" style={{ width: size, height: size }} />;
  if (parts.length >= 2) return <CollabPhoto names={parts} size={size} />;
  return <Avatar name={name} size={size} />;
}

function CollabPhoto({ names, size }) {
  const a = useArtistPhoto(names[0]);
  const b = useArtistPhoto(names[1]);
  const half = (src, n) => (src ? <img src={src} alt="" loading="lazy" /> : <Avatar name={n} size="100%" />);
  return (
    <div className="collab-photo" style={{ width: size, height: size }} title={names.join(' & ')}>
      <span>{half(a, names[0])}</span>
      <span>{half(b, names[1])}</span>
      {names.length > 2 && <em>+{names.length - 2}</em>}
    </div>
  );
}

// 2x2 mosaic of artwork for playlists
export function Cover({ tracks = [], icon = 'music', gradient }) {
  const arts = [...new Set(tracks.map((t) => t.artwork).filter(Boolean))].slice(0, 4);
  if (gradient)
    return (
      <div className="cover cover--grad" style={{ background: gradient }}>
        <Icon name={icon} size={48} />
      </div>
    );
  if (arts.length >= 4)
    return (
      <div className="cover cover--grid">
        {arts.map((a) => (
          <img key={a} src={a} alt="" loading="lazy" />
        ))}
      </div>
    );
  if (arts.length) return <img className="cover" src={arts[0]} alt="" loading="lazy" />;
  return (
    <div className="cover cover--empty">
      <Icon name={icon} size={40} />
    </div>
  );
}

export function ErrorState({ message, retry }) {
  return (
    <div className="empty">
      <Icon name="wave" size={40} />
      <p>{message}</p>
      {retry && (
        <button className="btn" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Empty({ icon = 'music', title, children }) {
  return (
    <div className="empty">
      <Icon name={icon} size={40} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="page">
      <div className="skel-hero">
        <div className="skel skel-art" />
        <div className="skel-lines">
          <div className="skel" style={{ width: '20%' }} />
          <div className="skel skel-big" style={{ width: '60%' }} />
          <div className="skel" style={{ width: '35%' }} />
        </div>
      </div>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="skel skel-row" />
      ))}
    </div>
  );
}
