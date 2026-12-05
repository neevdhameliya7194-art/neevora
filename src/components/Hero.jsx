import Icon from './Icon.jsx';
import { Spinner } from './common.jsx';
import { useStore } from '../lib/store.js';
import { player, togglePlay } from '../state/player.js';

export function Hero({ image, art, kind, title, titleSlot, meta, round }) {
  return (
    <header className="hero" style={image ? { '--hero-img': `url("${image}")` } : undefined}>
      <div className={'hero-art' + (round ? ' round' : '')}>{art || <img src={image} alt="" />}</div>
      <div className="hero-text">
        <div className="hero-kind">{kind}</div>
        {titleSlot || <h1 className={'hero-title' + (title.length > 30 ? ' long' : '')}>{title}</h1>}
        <div className="hero-meta">{meta}</div>
      </div>
    </header>
  );
}

// Big play + shuffle buttons under a page header.
export function ActionRow({ source, onPlay, onShuffle, children }) {
  const active = useStore(player, (s) => s.source === source && s.index >= 0);
  const playing = useStore(player, (s) => s.playing);
  const loading = useStore(player, (s) => s.loading);
  const isPlaying = active && playing;
  return (
    <div className="action-row">
      <button
        className="play-big"
        aria-label={isPlaying ? 'Pause' : 'Play'}
        onClick={() => (active ? togglePlay() : onPlay())}
      >
        {active && loading ? <Spinner size={22} /> : <Icon key={isPlaying ? 'pause' : 'play'} name={isPlaying ? 'pause' : 'play'} size={26} />}
      </button>
      {onShuffle && (
        <button className="icon-btn icon-btn--lg" title="Shuffle play" aria-label="Shuffle play" onClick={onShuffle}>
          <Icon name="shuffle" size={24} />
        </button>
      )}
      {children}
    </div>
  );
}
