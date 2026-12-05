// Free full songs from Audius: music that artists themselves share and allow
// apps to stream. They play in Neevora's own player, so they keep going in the
// background and with the screen locked.
import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ErrorState } from '../components/common.jsx';
import { api, useApi } from '../lib/api.js';
import { playList } from '../state/player.js';

const GENRES = ['All', 'Electronic', 'Hip-Hop/Rap', 'Pop', 'R&B/Soul', 'Lo-Fi', 'Alternative', 'Acoustic', 'World'];

function Credit() {
  return (
    <p className="muted small free-credit">
      Shared by the artists on{' '}
      <a href="https://audius.co" target="_blank" rel="noreferrer">
        Audius
      </a>{' '}
      · full songs · keep playing with the screen off
    </p>
  );
}

export function FreeMusicShelf() {
  const [genre, setGenre] = useState('All');
  const [more, setMore] = useState(false);
  const { data, loading, error, retry } = useApi('audius:' + genre, () => api.audius(genre));
  const tracks = data?.tracks || [];
  return (
    <section className="section free-music">
      <div className="section-head">
        <h2>
          Free music <span className="badge badge--free">Background play</span>
        </h2>
        {tracks.length > 0 && (
          <button className="btn btn--accent" onClick={() => playList(tracks, 0, 'audius:' + genre)}>
            <Icon name="play" size={16} /> Play all
          </button>
        )}
      </div>
      <Credit />
      <div className="chips free-genres">
        {GENRES.map((g) => (
          <button key={g} className={'chip' + (g === genre ? ' on' : '')} aria-pressed={g === genre} onClick={() => (setGenre(g), setMore(false))}>
            {g === 'All' ? 'Trending' : g}
          </button>
        ))}
      </div>
      {loading && <div className="skel-list">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skel skel-row" />)}</div>}
      {error && <ErrorState message={error} retry={retry} />}
      {tracks.length > 0 && (
        <>
          <TrackList tracks={more ? tracks : tracks.slice(0, 6)} source={'audius:' + genre} header={false} />
          {tracks.length > 6 && (
            <button className="link-btn more" onClick={() => setMore(!more)}>
              {more ? 'Show less' : `Show all ${tracks.length}`}
            </button>
          )}
        </>
      )}
      {data && !tracks.length && <p className="muted">No free songs in this genre right now.</p>}
    </section>
  );
}

// On the Search page: matching free songs (verified artists only).
export function FreeMusicResults({ q }) {
  const key = q.length >= 2 ? 'audius-search:' + q.toLowerCase() : null;
  const { data } = useApi(key, () => api.audiusSearch(q));
  const tracks = data?.tracks || [];
  if (!tracks.length) return null;
  return (
    <section className="section free-music">
      <div className="section-head">
        <h2>
          Free on Audius <span className="badge badge--free">Background play</span>
        </h2>
        <button className="btn btn--accent" onClick={() => playList(tracks, 0, 'audius-search:' + q)}>
          <Icon name="play" size={16} /> Play all
        </button>
      </div>
      <Credit />
      <TrackList tracks={tracks.slice(0, 10)} source={'audius-search:' + q} header={false} showAlbum={false} />
    </section>
  );
}
