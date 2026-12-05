import { useState } from 'react';
import TrackList from '../components/TrackList.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { Card, Shelf } from '../components/Card.jsx';
import { ArtistPhoto, ErrorState, PageSkeleton } from '../components/common.jsx';
import Icon from '../components/Icon.jsx';
import { playRadio, radioPath } from './Radio.jsx';
import { api, useApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { settings } from '../state/settings.js';
import { playList, playShuffled } from '../state/player.js';
import { playAlbum } from '../state/actions.js';

export default function Artist({ id }) {
  const country = useStore(settings, (s) => s.country);
  const { data, loading, error, retry } = useApi(`artist:${country}:${id}`, () => api.artist(id));
  const [more, setMore] = useState(false);
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} retry={retry} />;

  const { artist, songs, albums, related = [] } = data;
  const source = 'artist:' + id;
  const fullAlbums = albums.filter((a) => a.trackCount > 3);
  const singles = albums.filter((a) => a.trackCount <= 3);
  const backdrop = artist.photo || albums[0]?.artwork || songs[0]?.artwork;

  return (
    <div className="page">
      <Hero
        image={backdrop}
        round
        art={<ArtistPhoto name={artist.name} photo={artist.photo} size="100%" />}
        kind={artist.original ? "Neevora Original artist" : "Artist"}
        title={artist.name}
        meta={<span>{artist.genre}</span>}
      />
      <ActionRow source={source} onPlay={() => playList(songs, 0, source)} onShuffle={() => playShuffled(songs, source)}>
        {!artist.original && (
          <>
            <button className="btn" onClick={() => playRadio(artist.name, id)} title={`Endless music from ${artist.name} and similar artists`}>
              <Icon name="wave" size={16} /> Radio
            </button>
            <a className="btn" href={'#' + radioPath(artist.name, id)}>
              See radio
            </a>
          </>
        )}
      </ActionRow>

      {songs.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Popular</h2>
          </div>
          <TrackList tracks={more ? songs : songs.slice(0, 8)} source={source} header={false} />
          {songs.length > 8 && (
            <button className="link-btn more" onClick={() => setMore(!more)}>
              {more ? 'Show less' : 'See more'}
            </button>
          )}
        </section>
      )}

      {fullAlbums.length > 0 && (
        <Shelf title="Albums">
          {fullAlbums.map((a) => (
            <Card key={a.id} to={'/album/' + a.id} image={a.artwork} title={a.title} subtitle={a.year + ' · Album'} onPlay={() => playAlbum(a.id)} />
          ))}
        </Shelf>
      )}

      {related.length > 0 && (
        <Shelf title="Fans also like">
          {related.slice(0, 12).map((r) => (
            <Card key={r.name} to={radioPath(r.name)} title={r.name} subtitle="Artist radio" round avatar photo={r.photo} badge="RADIO" onPlay={() => playRadio(r.name)} />
          ))}
        </Shelf>
      )}

      {singles.length > 0 && (
        <Shelf title="Singles & EPs">
          {singles.map((a) => (
            <Card key={a.id} to={'/album/' + a.id} image={a.artwork} title={a.title} subtitle={a.year + ' · Single'} onPlay={() => playAlbum(a.id)} />
          ))}
        </Shelf>
      )}
    </div>
  );
}
