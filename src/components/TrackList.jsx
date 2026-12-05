import Icon from './Icon.jsx';
import { ArtistLink, Bars, Explicit, LikeButton, Link } from './common.jsx';
import { useStore } from '../lib/store.js';
import { ms } from '../lib/format.js';
import { player, playList, togglePlay } from '../state/player.js';
import { openMenu } from '../state/ui.js';
import { trackMenu } from '../state/actions.js';

export default function TrackList({ tracks, source, numbered = true, showArt = true, showAlbum = true, playlistId = null, header = true }) {
  const currentId = useStore(player, (s) => s.queue[s.index]?.id);
  const playing = useStore(player, (s) => s.playing);
  const currentSource = useStore(player, (s) => s.source);

  return (
    <div className={'tracks' + (showAlbum ? '' : ' tracks--no-album')} role="list">
      {header && (
        <div className="track track--head" aria-hidden="true">
          <span className="track-num">#</span>
          <span>Title</span>
          {showAlbum && <span className="track-album">Album</span>}
          <span className="track-time">
            <Icon name="clock" size={16} />
          </span>
          <span />
        </div>
      )}
      {tracks.map((t, i) => {
        const isCurrent = t.id === currentId && (!source || !currentSource || currentSource === source);
        const onPlay = () => (isCurrent ? togglePlay() : playList(tracks, i, source));
        return (
          <div
            key={t.id + ':' + i}
            className={'track' + (isCurrent ? ' is-current' : '')}
            role="listitem"
            onClick={onPlay}
            onContextMenu={(e) => openMenu(e, trackMenu(t, { playlistId, index: i }))}
          >
            <span className="track-num">
              {isCurrent && playing ? <Bars /> : <span className="track-idx">{numbered ? i + 1 : <Icon name="music" size={16} />}</span>}
              <button className="track-play" aria-label={isCurrent && playing ? 'Pause' : `Play ${t.title}`}>
                <Icon name={isCurrent && playing ? 'pause' : 'play'} size={16} />
              </button>
            </span>
            <span className="track-main">
              {showArt && <img className="track-art" src={t.artwork} alt="" loading="lazy" />}
              <span className="track-text">
                <span className="track-title">{t.title}</span>
                <span className="track-sub">
                  {t.explicit && <Explicit />}
                  <ArtistLink track={t} />
                </span>
              </span>
            </span>
            {showAlbum && (
              <span className="track-album">
                {t.albumId ? (
                  <Link to={'/album/' + t.albumId} className="link-muted">
                    {t.album}
                  </Link>
                ) : (
                  t.album
                )}
              </span>
            )}
            <span className="track-time">
              <LikeButton track={t} size={16} />
              <span className="track-dur">{ms(t.duration)}</span>
            </span>
            <span className="track-more">
              <button
                className="icon-btn"
                aria-label={`More options for ${t.title}`}
                onClick={(e) => openMenu(e, trackMenu(t, { playlistId, index: i }))}
              >
                <Icon name="more" size={18} />
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
