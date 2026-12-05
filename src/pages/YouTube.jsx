import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { Card, Shelf } from '../components/Card.jsx';
import { Empty, ErrorState, PageSkeleton, Spinner } from '../components/common.jsx';
import { api, useApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { config } from '../state/settings.js';
import { playList, playShuffled } from '../state/player.js';
import { addToPlaylist, createPlaylist } from '../state/library.js';
import { go } from '../lib/router.js';
import { toast } from '../state/ui.js';

export async function playYtPlaylist(id) {
  try {
    const r = await api.ytPlaylist(id);
    if (!r.tracks.length) return toast("None of this playlist's songs can be played here");
    playList(r.tracks, 0, 'ytpl:' + id);
  } catch (e) {
    toast(e.message);
  }
}

const NeedsKey = () => (
  <Empty icon="video" title="YouTube playlists need full songs">
    Add your YouTube key (Settings → Audio quality) to browse and play YouTube playlists.
  </Empty>
);

function PlaylistGrid({ list }) {
  return (
    <div className="yt-grid">
      {list.map((p) => (
        <Card
          key={p.id}
          to={'/ytplaylist/' + p.id}
          cover={<img className="yt-cover" src={p.cover} alt="" loading="lazy" />}
          badge={`${p.count} songs`}
          title={p.title}
          subtitle={p.channel}
          onPlay={() => playYtPlaylist(p.id)}
        />
      ))}
    </div>
  );
}

/* ---------- Home shelf ---------- */
export function YouTubeShelf() {
  const youtube = useStore(config, (c) => c.youtube);
  const { data } = useApi(youtube ? 'ytpl:cat:top' : null, () => api.ytPlaylists({ category: 'top' }));
  if (!youtube || !data?.playlists?.length) return null;
  return (
    <Shelf
      title="YouTube playlists"
      action={
        <a className="link-btn" href="#/playlists">
          Show all
        </a>
      }
    >
      {data.playlists.slice(0, 10).map((p) => (
        <Card
          key={p.id}
          to={'/ytplaylist/' + p.id}
          cover={<img className="yt-cover" src={p.cover} alt="" loading="lazy" />}
          badge={`${p.count} songs`}
          title={p.title}
          subtitle={p.channel}
          onPlay={() => playYtPlaylist(p.id)}
        />
      ))}
    </Shelf>
  );
}

/* ---------- Browse page ---------- */
export function YouTubePlaylists() {
  const youtube = useStore(config, (c) => c.youtube);
  const [category, setCategory] = useState('top');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const key = !youtube ? null : term ? 'ytpl:q:' + term.toLowerCase() : 'ytpl:cat:' + category;
  const { data, loading, error, retry } = useApi(key, () => (term ? api.ytPlaylists({ q: term }) : api.ytPlaylists({ category })));

  if (!youtube) return <NeedsKey />;
  return (
    <div className="page">
      <h1 className="page-title">YouTube playlists</h1>
      <p className="muted page-lead">Ready-made playlists from YouTube, played right here in Neevora.</p>
      <form
        className="search-box"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(q.trim());
        }}
      >
        <Icon name="search" size={20} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search YouTube playlists, then press Enter" aria-label="Search YouTube playlists" />
        {loading && <Spinner size={18} />}
        {term && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Clear search"
            onClick={() => {
              setQ('');
              setTerm('');
            }}
          >
            <Icon name="close" size={18} />
          </button>
        )}
      </form>
      {!term && (
        <div className="chips yt-cats">
          {(data?.categories || []).map((c) => (
            <button key={c.id} className={'chip' + (c.id === category ? ' chip--on' : '')} onClick={() => setCategory(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      )}
      <section className="section">
        {loading && <div className="skel-list">{Array.from({ length: 3 }, (_, i) => <div key={i} className="skel skel-row" />)}</div>}
        {error && <ErrorState message={error} retry={retry} />}
        {data && (data.playlists.length ? <PlaylistGrid list={data.playlists} /> : <Empty icon="search" title="No playlists found" />)}
      </section>
    </div>
  );
}

/* ---------- One playlist ---------- */
export function YouTubePlaylist({ id }) {
  const youtube = useStore(config, (c) => c.youtube);
  const { data, loading, error, retry } = useApi(youtube ? 'ytpl:' + id : null, () => api.ytPlaylist(id));
  if (!youtube) return <NeedsKey />;
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} retry={retry} />;
  const source = 'ytpl:' + id;
  const { playlist, tracks } = data;
  return (
    <div className="page">
      <Hero
        image={playlist.cover}
        art={<img className="yt-hero-cover" src={playlist.cover} alt="" />}
        kind="YouTube playlist"
        title={playlist.title}
        meta={
          <span>
            {playlist.channel} · {tracks.length} songs ·{' '}
            <a href={'https://www.youtube.com/playlist?list=' + playlist.id} target="_blank" rel="noopener noreferrer">
              Open on YouTube
            </a>
          </span>
        }
      />
      <ActionRow source={source} onPlay={() => playList(tracks, 0, source)} onShuffle={() => playShuffled(tracks, source)}>
        <button
          className="btn"
          onClick={() => {
            const pid = createPlaylist(playlist.title.slice(0, 60));
            for (const t of tracks) addToPlaylist(pid, t);
            toast('Saved to Your Library');
            go('/playlist/' + pid);
          }}
        >
          <Icon name="plus" size={16} /> Save to library
        </button>
      </ActionRow>
      {tracks.length ? <TrackList tracks={tracks} source={source} /> : <Empty title="None of these songs can be played outside YouTube" />}
    </div>
  );
}
