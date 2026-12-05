import TrackList from '../components/TrackList.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { ErrorState, Link, PageSkeleton } from '../components/common.jsx';
import { api, useApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { longDuration } from '../lib/format.js';
import { settings } from '../state/settings.js';
import { playList, playShuffled } from '../state/player.js';

export default function Album({ id }) {
  const country = useStore(settings, (s) => s.country);
  const { data, loading, error, retry } = useApi(`album:${country}:${id}`, () => api.album(id));
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} retry={retry} />;

  const { album, tracks } = data;
  const source = 'album:' + id;
  const total = tracks.reduce((sum, t) => sum + t.duration, 0);
  const kind = album.trackCount <= 3 ? 'Single' : 'Album';

  return (
    <div className="page">
      <Hero
        image={album.artwork}
        kind={kind}
        title={album.title}
        meta={
          <>
            {album.artistId ? <Link to={'/artist/' + album.artistId}>{album.artist}</Link> : album.artist}
            <span>· {album.year}</span>
            <span>
              · {tracks.length} song{tracks.length === 1 ? '' : 's'}, {longDuration(total)}
            </span>
          </>
        }
      />
      <ActionRow source={source} onPlay={() => playList(tracks, 0, source)} onShuffle={() => playShuffled(tracks, source)} />
      <TrackList tracks={tracks} source={source} showArt={false} showAlbum={false} />
      {album.copyright && <p className="fine">{album.copyright}</p>}
    </div>
  );
}
