import { useEffect } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { Card, MixCover, Shelf } from '../components/Card.jsx';
import { ArtistPhoto, Empty, ErrorState, PageSkeleton } from '../components/common.jsx';
import { api, useApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { settings } from '../state/settings.js';
import { playList, playShuffled } from '../state/player.js';
import { createPlaylist, addToPlaylist } from '../state/library.js';
import { loadMixes, mixes } from '../state/mixes.js';
import { profile } from '../state/profile.js';
import { go } from '../lib/router.js';
import { toast } from '../state/ui.js';

export const radioPath = (name, artistId) => '/radio/' + encodeURIComponent(name) + (artistId ? '?artist=' + artistId : '');

export async function playRadio(name, artistId) {
  try {
    const r = await api.radio(name, artistId);
    playList(r.tracks, 0, 'radio:' + name.toLowerCase());
  } catch (e) {
    toast(e.message);
  }
}

function saveAsPlaylist(name, tracks) {
  const id = createPlaylist(name);
  for (const t of tracks) addToPlaylist(id, t);
  toast(`Saved "${name}" to Your Library`);
  go('/playlist/' + id);
}

/* ---------- One artist's radio ---------- */
export function Radio({ name, artistId }) {
  const country = useStore(settings, (s) => s.country);
  const { data, loading, error, retry } = useApi(`radio:${country}:${name.toLowerCase()}`, () => api.radio(name, artistId));
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} retry={retry} />;
  const source = 'radio:' + name.toLowerCase();
  const withArtists = data.related.slice(0, 3).map((r) => r.name);

  return (
    <div className="page">
      <Hero
        image={data.photo}
        round
        art={
          <div className="radio-art">
            <ArtistPhoto name={data.name} photo={data.photo} size="100%" />
            <span className="radio-badge">
              <Icon name="wave" size={14} /> RADIO
            </span>
          </div>
        }
        kind="Artist radio"
        title={`${data.name} Radio`}
        meta={<span>With {withArtists.length ? withArtists.join(', ') + ' and more' : 'similar artists'} · {data.tracks.length} songs</span>}
      />
      <ActionRow source={source} onPlay={() => playList(data.tracks, 0, source)} onShuffle={() => playShuffled(data.tracks, source)}>
        <button className="btn" onClick={() => saveAsPlaylist(`${data.name} Radio`, data.tracks)}>
          <Icon name="plus" size={16} /> Save as playlist
        </button>
      </ActionRow>
      <TrackList tracks={data.tracks} source={source} />
      {data.related.length > 0 && (
        <Shelf title="More radios like this">
          {data.related.map((r) => (
            <Card key={r.name} to={radioPath(r.name)} title={r.name} subtitle="Artist radio" round avatar photo={r.photo} badge="RADIO" onPlay={() => playRadio(r.name)} />
          ))}
        </Shelf>
      )}
    </div>
  );
}

/* ---------- Browse all radios ---------- */
export function Radios() {
  const country = useStore(settings, (s) => s.country);
  const viewer = useStore(profile, (p) => p.id);
  const mine = useStore(mixes, (m) => m.list);
  const { data, loading, error, retry } = useApi('radios:' + country, api.radios);
  useEffect(() => {
    if (viewer) loadMixes();
  }, [viewer]);

  // Radios for the artists behind this viewer's mixes come first.
  const yours = [];
  for (const m of mine.filter((m) => m.key.startsWith('daily'))) {
    const n = m.description.split(',')[0];
    if (n && !yours.some((y) => y.name === n)) yours.push({ name: n, photo: m.photo });
  }

  return (
    <div className="page">
      <h1 className="page-title">Artist radios</h1>
      <p className="muted page-lead">Endless music from an artist and others like them. Every artist has one: open any artist and press Radio.</p>
      {yours.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Your radios</h2>
          </div>
          <div className="radio-grid">
            {yours.map((r) => (
              <Card key={r.name} to={radioPath(r.name)} title={r.name} subtitle="Based on your listening" round avatar photo={r.photo} badge="RADIO" onPlay={() => playRadio(r.name)} />
            ))}
          </div>
        </section>
      )}
      <section className="section">
        <div className="section-head">
          <h2>Popular artist radios</h2>
        </div>
        {loading && <div className="skel-list">{Array.from({ length: 3 }, (_, i) => <div key={i} className="skel skel-row" />)}</div>}
        {error && <ErrorState message={error} retry={retry} />}
        {data && (
          <div className="radio-grid">
            {data.radios.map((r) => (
              <Card key={r.name} to={radioPath(r.name)} title={r.name} subtitle="Artist radio" round avatar photo={r.photo} badge="RADIO" onPlay={() => playRadio(r.name)} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------- Made for you ---------- */
export function MadeForYouShelf() {
  const viewer = useStore(profile, (p) => p.id);
  const name = useStore(profile, (p) => p.name);
  const st = useStore(mixes);
  useEffect(() => {
    if (viewer) loadMixes();
  }, [viewer]);
  if (!viewer) return null;
  const first = (name || '').split(' ')[0];

  if (st.status === 'ready' && !st.list.length) {
    return (
      <section className="shelf">
        <div className="section-head">
          <h2>Made for {first}</h2>
        </div>
        <div className="mix-empty">
          <Icon name="wave" size={22} />
          <span>Play or like a few songs and Neevora will make playlists just for you.</span>
        </div>
      </section>
    );
  }
  if (st.status !== 'ready') return null;
  return (
    <Shelf title={`Made for ${first}`}>
      {st.list.map((m, i) => (
        <Card
          key={m.key}
          to={'/mix/' + m.key}
          cover={<MixCover title={m.title} photo={m.photo} index={i} />}
          title={m.title}
          subtitle={m.description}
          onPlay={() => playList(m.tracks, 0, 'mix:' + m.key)}
        />
      ))}
    </Shelf>
  );
}

export function Mix({ mixKey }) {
  const st = useStore(mixes);
  const viewer = useStore(profile, (p) => p.id);
  useEffect(() => {
    if (viewer) loadMixes();
  }, [viewer]);
  if (st.status === 'loading' || st.status === 'idle') return <PageSkeleton />;
  if (st.status === 'error') return <ErrorState message="Couldn't make your mixes right now." retry={() => loadMixes(true)} />;
  const index = st.list.findIndex((m) => m.key === mixKey);
  const m = st.list[index];
  if (!m) return <Empty title="This mix isn't ready yet">Keep listening and it'll appear on Home.</Empty>;
  const source = 'mix:' + m.key;
  return (
    <div className="page">
      <Hero
        image={m.photo}
        art={<MixCover title={m.title} photo={m.photo} index={index} />}
        kind="Made for you"
        title={m.title}
        meta={<span>{m.description} · {m.tracks.length} songs</span>}
      />
      <ActionRow source={source} onPlay={() => playList(m.tracks, 0, source)} onShuffle={() => playShuffled(m.tracks, source)}>
        <button className="btn" onClick={() => saveAsPlaylist(m.title, m.tracks)}>
          <Icon name="plus" size={16} /> Save as playlist
        </button>
      </ActionRow>
      <TrackList tracks={m.tracks} source={source} />
    </div>
  );
}
