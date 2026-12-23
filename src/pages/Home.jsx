import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { Card, Shelf } from '../components/Card.jsx';
import { Cover, ErrorState } from '../components/common.jsx';
import { useApi, api } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { greeting } from '../lib/format.js';
import { countryName, settings } from '../state/settings.js';
import { library } from '../state/library.js';
import { playList } from '../state/player.js';
import { playAlbum } from '../state/actions.js';
import { profile } from '../state/profile.js';
import { MadeForYouShelf, playRadio, radioPath } from './Radio.jsx';
import { YouTubeShelf } from './YouTube.jsx';
import { FreeMusicShelf } from './FreeMusic.jsx';
import { CommandBar, MoodShelf, RegionalShelf } from './Moods.jsx';
import { focus } from '../state/focus.js';
import { CapsuleReady, ContinueCard, DiscoverTiles, FlowCard } from './Discover.jsx';
import { DailyMixShelf } from './DailyMix.jsx';
import NewReleasesShelf from '../components/NewReleases.jsx';
import { PodcastsHome } from '../components/PodcastShelves.jsx';
import { NewsCard, RemindPrompt, YourWeek } from '../components/Engage.jsx';

export const MOODS = [
  ['Bollywood', 'bollywood hits', '#e8590c'],
  ['Punjabi', 'punjabi hits', '#d6336c'],
  ['Romantic', 'romantic hindi', '#c2255c'],
  ['Lo-fi', 'lofi', '#5f3dc4'],
  ['Workout', 'workout', '#2b8a3e'],
  ['Hip-Hop', 'hip hop', '#1971c2'],
  ['Pop', 'pop hits', '#ae3ec9'],
  ['Devotional', 'bhajan', '#f08c00'],
  ['90s Hindi', '90s hindi', '#0c8599'],
  ['Indie', 'indie', '#5c677d'],
  ['Party', 'party', '#e03131'],
  ['Chill', 'chill', '#1098ad'],
  ['Ghazal', 'ghazal', '#8d6e63'],
  ['K-Pop', 'kpop', '#f06595'],
  ['Rock', 'rock', '#495057'],
  ['EDM', 'edm', '#3b5bdb'],
];

// Tiles for real moods open a mood mix made for the listener; genres search.
const MOOD_MIX = { Romantic: 'romantic', 'Lo-fi': 'chill', Workout: 'energetic', Devotional: 'devotional', '90s Hindi': 'nostalgic', Party: 'party', Chill: 'chill' };
export function MoodGrid() {
  return (
    <div className="moods">
      {MOODS.map(([label, q, color]) => (
        <a
          key={label}
          className="mood"
          href={MOOD_MIX[label] ? `#/mood/${MOOD_MIX[label]}${label === '90s Hindi' || label === 'Romantic' ? '?lang=hindi' : ''}` : '#/search?q=' + encodeURIComponent(q)}
          style={{ background: color }}
        >
          {label}
        </a>
      ))}
    </div>
  );
}

// Study & Focus mode, with today's rounds.
function FocusTile() {
  const f = useStore(focus);
  return (
    <a className="focus-tile" href="#/focus">
      <span className="focus-tile-icon">
        <Icon name="clock" size={22} />
      </span>
      <span>
        <b>Study &amp; Focus</b>
        <small>{f.phase !== 'idle' ? (f.phase === 'work' ? 'Focusing now' : 'On a break') : f.sessions ? `${f.sessions} round${f.sessions === 1 ? '' : 's'} today · start another` : 'Pomodoro timer with focus music'}</small>
      </span>
      <Icon name="chevron-right" size={18} />
    </a>
  );
}

function QuickTiles() {
  const liked = useStore(library, (s) => s.liked);
  const playlists = useStore(library, (s) => s.playlists);
  const recent = useStore(library, (s) => s.recent);

  const albums = [];
  const seen = new Set();
  for (const t of recent) {
    if (!t.albumId || seen.has(t.albumId)) continue;
    seen.add(t.albumId);
    albums.push(t);
  }
  const tiles = [
    { key: 'liked', to: '/liked', title: 'Liked Songs', cover: <Cover gradient="linear-gradient(135deg,#8a3ffc,#ff4fbf)" icon="heart-fill" />, play: liked.length ? () => playList(liked, 0, 'liked') : null },
    ...playlists.map((p) => ({ key: p.id, to: '/playlist/' + p.id, title: p.name, cover: <Cover tracks={p.tracks} />, play: p.tracks.length ? () => playList(p.tracks, 0, 'playlist:' + p.id) : null })),
    ...albums.map((t) => ({ key: 'a' + t.albumId, to: '/album/' + t.albumId, title: t.album, cover: <img className="cover" src={t.artwork} alt="" />, play: () => playAlbum(t.albumId) })),
  ].slice(0, 8);

  if (tiles.length < 2) return null;
  return (
    <div className="tiles">
      {tiles.map((t) => (
        <a key={t.key} className="tile" href={'#' + t.to}>
          {t.cover}
          <span>{t.title}</span>
          {t.play && (
            <button
              className="tile-play"
              aria-label={`Play ${t.title}`}
              onClick={(e) => {
                e.preventDefault();
                t.play();
              }}
            >
              <Icon name="play" size={16} />
            </button>
          )}
        </a>
      ))}
    </div>
  );
}

// Songs made for Neevora, played in full.
function OriginalsShelf() {
  const { data } = useApi('originals', api.originals);
  const tracks = data?.tracks || [];
  if (!tracks.length) return null;
  const artists = [...new Set(tracks.map((t) => t.artist))];
  return (
    <section className="section originals">
      <div className="originals-head">
        <img src={tracks[0].artwork} alt="" className="originals-art" />
        <div className="originals-text">
          <span className="originals-kind">
            <img src="/logo.png" alt="" width="16" height="16" /> Neevora Originals
          </span>
          <h2>
            New music by{' '}
            <a href={'#/artist/' + tracks[0].artistId} className="originals-artist">
              {artists.join(', ')}
            </a>
          </h2>
          <p className="muted small">
            {tracks.length} song{tracks.length === 1 ? '' : 's'}, only on Neevora · full length
          </p>
        </div>
        <button className="btn btn--accent" onClick={() => playList(tracks, 0, 'originals')}>
          <Icon name="play" size={16} /> Play
        </button>
      </div>
      <TrackList tracks={tracks} source="originals" header={false} />
    </section>
  );
}

function RadiosShelf() {
  const country = useStore(settings, (s) => s.country);
  const { data } = useApi('radios:' + country, api.radios);
  if (!data?.radios?.length) return null;
  return (
    <Shelf
      title="Artist radios"
      action={
        <a className="link-btn" href="#/radios">
          Show all
        </a>
      }
    >
      {data.radios.map((r) => (
        <Card key={r.name} to={radioPath(r.name)} title={r.name} subtitle="Artist radio" round avatar photo={r.photo} badge="RADIO" onPlay={() => playRadio(r.name)} />
      ))}
    </Shelf>
  );
}

export default function Home() {
  const viewerName = useStore(profile, (p) => p.name);
  const country = useStore(settings, (s) => s.country);
  const recent = useStore(library, (s) => s.recent);
  const { data, loading, error, retry } = useApi('charts:' + country, api.charts);
  const [showAll, setShowAll] = useState(false);

  return (
    <div className="page home">
      <h1 className="greeting">
        {greeting()}
        {viewerName ? `, ${viewerName.split(" ")[0]}` : ""}
      </h1>
      <CommandBar />

      <YourWeek />

      <NewsCard />

      <RemindPrompt />

      <FlowCard />

      <ContinueCard />

      <CapsuleReady />

      <QuickTiles />

      <DailyMixShelf />

      <NewReleasesShelf />

      <OriginalsShelf />

      <MadeForYouShelf />

      <MoodShelf />

      <div className="home-links">
        <DiscoverTiles />
        <FocusTile />
        <PodcastsHome />
      </div>

      <section className="section">
        <div className="section-head">
          <h2>Trending in {countryName(country)}</h2>
          {data?.songs?.length > 0 && (
            <button className="btn btn--accent" onClick={() => playList(data.songs, 0, 'charts')}>
              <Icon name="play" size={16} /> Play all
            </button>
          )}
        </div>
        {loading && <div className="skel-list">{Array.from({ length: 5 }, (_, i) => <div key={i} className="skel skel-row" />)}</div>}
        {error && <ErrorState message={error} retry={retry} />}
        {data && (
          <>
            <TrackList tracks={showAll ? data.songs : data.songs.slice(0, 10)} source="charts" header={false} />
            {data.songs.length > 10 && (
              <button className="link-btn more" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show less' : `Show all ${data.songs.length}`}
              </button>
            )}
          </>
        )}
      </section>

      <FreeMusicShelf />

      <RegionalShelf />

      {recent.length > 0 && (
        <Shelf title="Recently played">
          {recent.slice(0, 16).map((t, i) => (
            <Card
              key={t.id}
              to={t.albumId ? '/album/' + t.albumId : '/'}
              image={t.artwork}
              title={t.title}
              subtitle={t.artist}
              onPlay={() => playList(recent, i, 'recent')}
            />
          ))}
        </Shelf>
      )}

      <RadiosShelf />

      <YouTubeShelf />

      {data?.albums?.length > 0 && (
        <Shelf title="Top albums right now">
          {data.albums.map((a) => (
            <Card key={a.id} to={'/album/' + a.id} image={a.artwork} title={a.title} subtitle={a.artist} onPlay={() => playAlbum(a.id)} />
          ))}
        </Shelf>
      )}

      <section className="section">
        <div className="section-head">
          <h2>Moods &amp; genres</h2>
        </div>
        <MoodGrid />
      </section>
    </div>
  );
}
