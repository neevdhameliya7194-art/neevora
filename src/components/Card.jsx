import Icon from './Icon.jsx';
import { ArtistPhoto } from './common.jsx';

// avatar: show the artist's photo (looked up by name).  cover: any custom artwork.
export function Card({ to, image, title, subtitle, round, avatar, photo, cover, badge, onPlay }) {
  return (
    <a className="card" href={'#' + to}>
      <div className={'card-art' + (round ? ' round' : '')}>
        {cover || (avatar ? <ArtistPhoto name={title} photo={photo} size="100%" /> : <img src={image} alt="" loading="lazy" />)}
        {badge && <span className="card-badge">{badge}</span>}
        {onPlay && (
          <button
            className="card-play"
            aria-label={`Play ${title}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onPlay();
            }}
          >
            <Icon name="play" size={20} />
          </button>
        )}
      </div>
      <div className="card-title">{title}</div>
      {subtitle && <div className="card-sub">{subtitle}</div>}
    </a>
  );
}

export function Shelf({ title, children, action }) {
  return (
    <section className="shelf">
      <div className="section-head">
        <h2>{title}</h2>
        {action}
      </div>
      <div className="shelf-row">{children}</div>
    </section>
  );
}

// Cover for a made-for-you mix: an artist photo washed in Neevora's colours, with the mix name.
export function MixCover({ title, photo, index = 0 }) {
  const tints = [
    'linear-gradient(160deg, rgba(138, 63, 252,.15), rgba(138, 63, 252,.85))',
    'linear-gradient(160deg, rgba(217, 53, 198,.15), rgba(217, 53, 198,.85))',
    'linear-gradient(160deg, rgba(255, 79, 191,.15), rgba(255, 79, 191,.8))',
    'linear-gradient(160deg, rgba(14,165,233,.15), rgba(14,120,233,.85))',
    'linear-gradient(160deg, rgba(34,197,94,.15), rgba(22,140,90,.85))',
  ];
  return (
    <div className="mix-cover">
      {photo && <img src={photo} alt="" loading="lazy" />}
      <span className="mix-tint" style={{ background: tints[index % tints.length] }} />
      <img className="mix-logo" src="/logo.png" alt="" />
      <b>{title}</b>
    </div>
  );
}
