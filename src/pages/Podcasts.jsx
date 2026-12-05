// Podcasts & talks: open podcasts (RSS, from Apple's free directory) that play
// in Neevora's own player (background, lock screen, car), and talks from
// YouTube (playlists and long videos, in YouTube's player) when the YouTube key
// is set up.
//   #/podcasts[?q=…]          browse and search
//   #/podcast/<id>[?feed=…]   one show: follow it, play its episodes
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Card, Shelf } from '../components/Card.jsx';
import { Hero } from '../components/Hero.jsx';
import { Empty, ErrorState, PageSkeleton, Spinner } from '../components/common.jsx';
import { FollowedShelf, PodcastCard, playPodcast, podcastPath } from '../components/PodcastShelves.jsx';
import { api, useApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { longDuration } from '../lib/format.js';
import { replace } from '../lib/router.js';
import { config, countryName, settings } from '../state/settings.js';
import { net } from '../state/network.js';
import { player, playList, togglePlay } from '../state/player.js';
import { podcasts, refreshFollow, toggleFollow } from '../state/podcasts.js';
import { toast } from '../state/ui.js';
import { playYtPlaylist } from './YouTube.jsx';
import { TALK_CATEGORIES } from '../../core/talks.js';
import '../podcasts.css';

// What to ask Apple's podcast directory for, for each kind of talk.
const APPLE = {
  hindi: ['hindi podcast'],
  horror: ['hindi horror'],
  spiritual: ['osho', 'sadhguru'],
  motivation: ['motivation hindi'],
  stories: ['hindi kahani'],
  katha: ['bhagavad gita', 'katha'],
  mythology: ['mahabharata'],
  comedy: ['hindi comedy'],
  kids: ['kids stories hindi'],
  crime: ['crime hindi'],
  business: ['business india'],
  english: ['english podcast india'],
};

// Several directory searches as one list (a failed one is skipped).
async function searchMany(queries) {
  const all = await Promise.allSettled(queries.map((q) => api.podcastSearch(q)));
  if (all.every((r) => r.status === 'rejected')) throw all[0].reason;
  const seen = new Set();
  const out = [];
  for (const r of all) for (const p of r.value?.podcasts || []) if (!seen.has(p.id) && seen.add(p.id)) out.push(p);
  return { podcasts: out };
}

// Becomes true once the element is near the screen: shelves further down
// load only when the listener scrolls to them (fewer requests, less data).
function useNear() {
  const ref = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !ref.current) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (setNear(true), io.disconnect()), { rootMargin: '300px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near]);
  return [ref, near];
}

const useYouTube = () => useStore(config, (c) => Boolean(c.youtube));
const useOnline = () => useStore(net, (n) => n.online !== false);

function TalkPlaylistCard({ p }) {
  return (
    <Card
      to={'/ytplaylist/' + p.id}
      cover={<img className="yt-cover" src={p.cover} alt="" loading="lazy" />}
      badge={`${p.count} videos`}
      title={p.title}
      subtitle={(p.channel ? p.channel + ' · ' : '') + 'YouTube'}
      onPlay={() => playYtPlaylist(p.id)}
    />
  );
}

const SkelShelf = ({ title }) => (
  <section className="shelf pod-skel" aria-busy="true">
    <div className="section-head">
      <h2>{title}</h2>
    </div>
    <div className="shelf-row">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="skel pod-skel-card" />
      ))}
    </div>
  </section>
);

/* ---------- One kind of talk, as a shelf: open podcasts first, then YouTube ---------- */
function CategoryShelf({ cat, youtube, onMore }) {
  const [ref, near] = useNear();
  const apple = useApi(near ? 'podcat:' + cat.id : null, () => searchMany(APPLE[cat.id] || [cat.name]));
  const yt = useApi(near && youtube ? 'talks:' + cat.id : null, () => api.ytTalks(cat.id));
  const pods = apple.data?.podcasts || [];
  const lists = yt.data?.disabled ? [] : yt.data?.playlists || [];
  const busy = !near || apple.loading || (youtube && yt.loading);
  return (
    <div ref={ref} className="pod-lazy">
      {busy && !pods.length && !lists.length ? (
        <SkelShelf title={cat.name} />
      ) : pods.length || lists.length ? (
        <Shelf
          title={cat.name}
          action={
            <button className="link-btn" onClick={() => onMore(cat.id)}>
              Show all
            </button>
          }
        >
          {pods.slice(0, 10).map((p) => (
            <PodcastCard key={'p' + p.id} p={p} />
          ))}
          {lists.slice(0, 10).map((p) => (
            <TalkPlaylistCard key={'y' + p.id} p={p} />
          ))}
        </Shelf>
      ) : null}
    </div>
  );
}

function TopShelf() {
  const country = useStore(settings, (s) => s.country);
  const { data, loading, error, retry } = useApi('podtop:' + country, api.podcastsTop);
  const title = `Top podcasts in ${countryName(country)}`;
  if (loading) return <SkelShelf title={title} />;
  if (error)
    return (
      <section className="section">
        <div className="section-head">
          <h2>{title}</h2>
        </div>
        <ErrorState message={error} retry={retry} />
      </section>
    );
  if (!data?.podcasts?.length) return null;
  return (
    <Shelf title={title}>
      {data.podcasts.slice(0, 30).map((p, i) => (
        <Card
          key={p.id}
          to={podcastPath(p)}
          image={p.artwork}
          title={p.title}
          subtitle={p.author}
          badge={'#' + (i + 1)}
          onPlay={() => playPodcast(p)}
        />
      ))}
    </Shelf>
  );
}

/* ---------- A kind of talk, in full ---------- */
function CategoryView({ cat, youtube }) {
  const apple = useApi('podcat:' + cat.id, () => searchMany(APPLE[cat.id] || [cat.name]));
  const yt = useApi(youtube ? 'talks:' + cat.id : null, () => api.ytTalks(cat.id));
  const pods = apple.data?.podcasts || [];
  const lists = yt.data?.disabled ? [] : yt.data?.playlists || [];
  return (
    <>
      <section className="section">
        <div className="section-head">
          <h2>Podcasts</h2>
        </div>
        {apple.loading && <div className="pod-grid">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skel pod-skel-card" />)}</div>}
        {apple.error && <ErrorState message={apple.error} retry={apple.retry} />}
        {apple.data && (pods.length ? <div className="pod-grid">{pods.map((p) => <PodcastCard key={p.id} p={p} />)}</div> : <Empty icon="mic" title="No podcasts found" />)}
      </section>
      {youtube && !yt.data?.disabled && (
        <section className="section">
          <div className="section-head">
            <h2>On YouTube</h2>
          </div>
          {yt.loading && <div className="pod-grid">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skel pod-skel-card" />)}</div>}
          {yt.error && <ErrorState message={yt.error} retry={yt.retry} />}
          {yt.data && (lists.length ? <div className="yt-grid">{lists.map((p) => <TalkPlaylistCard key={p.id} p={p} />)}</div> : <Empty icon="video" title="No YouTube playlists found" />)}
        </section>
      )}
    </>
  );
}

/* ---------- Search: open podcasts and long YouTube videos ---------- */
function SearchResults({ term, youtube }) {
  const [length, setLength] = useState('long');
  const pods = useApi('podsearch:' + term.toLowerCase(), () => api.podcastSearch(term));
  const eps = useApi(youtube ? `talkq:${length}:${term.toLowerCase()}` : null, () => api.ytEpisodes(term, length));
  const list = pods.data?.podcasts || [];
  const episodes = eps.data?.disabled ? null : eps.data?.episodes || [];
  return (
    <>
      <section className="section">
        <div className="section-head">
          <h2>Podcasts</h2>
        </div>
        {pods.loading && <div className="pod-grid">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skel pod-skel-card" />)}</div>}
        {pods.error && <ErrorState message={pods.error} retry={pods.retry} />}
        {pods.data &&
          (list.length ? (
            <div className="pod-grid">
              {list.map((p) => (
                <PodcastCard key={p.id} p={p} />
              ))}
            </div>
          ) : (
            <Empty icon="search" title={`No podcasts for "${term}"`}>
              Try other words, or the show's name.
            </Empty>
          ))}
      </section>
      {youtube && !eps.data?.disabled && (
        <section className="section">
          <div className="section-head">
            <h2>Talks &amp; episodes on YouTube</h2>
            <div className="chips pod-len" role="group" aria-label="Length">
              <button className={'chip' + (length === 'long' ? ' chip--on' : '')} onClick={() => setLength('long')}>
                Over 20 min
              </button>
              <button className={'chip' + (length === 'medium' ? ' chip--on' : '')} onClick={() => setLength('medium')}>
                4–20 min
              </button>
            </div>
          </div>
          {eps.loading && <div className="skel-list">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skel skel-row" />)}</div>}
          {eps.error && <ErrorState message={eps.error} retry={eps.retry} />}
          {episodes && (episodes.length ? <EpisodeList episodes={episodes} source={'talks:' + term} /> : <Empty icon="video" title="No long videos found" />)}
        </section>
      )}
    </>
  );
}

/* ---------- Browse page ---------- */
export function Podcasts({ q: routeQ = '' }) {
  const youtube = useYouTube();
  const online = useOnline();
  const [q, setQ] = useState(routeQ);
  const [term, setTerm] = useState(routeQ.trim());
  const [cat, setCat] = useState(null);
  const top = useRef(null);
  const category = TALK_CATEGORIES.find((c) => c.id === cat);

  useEffect(() => {
    replace('/podcasts' + (term ? '?q=' + encodeURIComponent(term) : ''));
  }, [term]);
  const pick = (id) => {
    setCat(id);
    setTerm('');
    setQ('');
    top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  return (
    <div className="page podcasts" ref={top}>
      <h1 className="page-title">Podcasts &amp; talks</h1>
      <p className="muted page-lead">Stories, horror, spiritual talks, motivation, comedy and more. Podcasts keep playing with the screen off.</p>
      <form
        className="search-box"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(q.trim());
          if (q.trim()) setCat(null);
          e.currentTarget.querySelector('input')?.blur();
        }}
      >
        <Icon name="search" size={20} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search podcasts and talks, then press Enter" aria-label="Search podcasts and talks" enterKeyHint="search" autoComplete="off" />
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
        <div className="chips pod-cats">
          <button className={'chip' + (!cat ? ' chip--on' : '')} onClick={() => setCat(null)}>
            All
          </button>
          {TALK_CATEGORIES.map((c) => (
            <button key={c.id} className={'chip' + (c.id === cat ? ' chip--on' : '')} onClick={() => pick(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      )}

      {!online && (
        <p className="note pod-offline">
          <Icon name="offline" size={16} /> You're offline. Podcasts you follow are below; episodes play once you're back online (or from Downloads).
        </p>
      )}

      {term ? (
        online ? <SearchResults key={term} term={term} youtube={youtube} /> : <FollowedShelf />
      ) : category ? (
        <CategoryView key={category.id} cat={category} youtube={youtube} />
      ) : (
        <>
          <FollowedShelf />
          {online && <TopShelf />}
          {online && TALK_CATEGORIES.map((c) => <CategoryShelf key={c.id} cat={c} youtube={youtube} onMore={pick} />)}
          {!youtube && online && <p className="muted small pod-note">Talks from YouTube show up here when full songs are switched on.</p>}
        </>
      )}
    </div>
  );
}

/* ---------- Episodes ---------- */
function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days >= 0 && days < 1) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}

function EpisodeList({ episodes, source, step = 50 }) {
  const [shown, setShown] = useState(step);
  const current = useStore(player, (s) => (s.source === source ? s.queue[s.index]?.id || null : null));
  const playing = useStore(player, (s) => s.playing);
  const loading = useStore(player, (s) => s.loading);
  return (
    <>
      <ol className="pod-eps">
        {episodes.slice(0, shown).map((ep, i) => {
          const on = current === ep.id;
          const meta = [when(ep.published), ep.duration ? longDuration(ep.duration) : '', ep.videoId ? ep.artist : ''].filter(Boolean).join(' · ');
          return (
            <li key={ep.id}>
              <button
                type="button"
                className={'pod-ep' + (on ? ' on' : '')}
                aria-label={(on && playing ? 'Pause ' : 'Play ') + ep.title}
                onClick={() => (on ? togglePlay() : playList(episodes, i, source))}
              >
                {ep.artwork && <img className={'pod-ep-art' + (ep.videoId ? ' wide' : '')} src={ep.artwork} alt="" loading="lazy" />}
                <span className="pod-ep-text">
                  <b>{ep.title}</b>
                  {meta && <small>{meta}</small>}
                  {ep.description && <span className="pod-ep-desc">{ep.description}</span>}
                </span>
                <span className="pod-ep-play" aria-hidden="true">
                  {on && loading ? <Spinner size={18} /> : <Icon name={on && playing ? 'pause' : 'play'} size={18} />}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {episodes.length > shown && (
        <button className="link-btn more" onClick={() => setShown(shown + step)}>
          Show more episodes ({episodes.length - shown} left)
        </button>
      )}
    </>
  );
}

/* ---------- One podcast ---------- */
export function PodcastPage({ id, feed = '' }) {
  const online = useOnline();
  const saved = useStore(podcasts, (s) => s.follows.find((p) => p.id === id) || null);
  const following = useStore(podcasts, (s) => s.follows.some((p) => p.id === id));
  const feedUrl = feed || saved?.feed || '';
  const { data, loading, error, retry } = useApi(id ? `podfeed:${id}:${feedUrl}` : null, () => api.podcastFeed({ feed: feedUrl, id }));
  const [oldest, setOldest] = useState(false);
  const [more, setMore] = useState(false);

  const podcast = data?.podcast;
  // Following already: keep its saved picture and feed address up to date.
  useEffect(() => {
    if (podcast) refreshFollow({ ...podcast, id, artwork: saved?.artwork || podcast.artwork });
  }, [podcast]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!id) return <Empty icon="mic" title="Podcast not found" />;
  if (loading) return <PageSkeleton />;
  if (error)
    return (
      <div className="page">
        {saved && <h1 className="page-title">{saved.title}</h1>}
        <ErrorState message={online ? error : "You're offline. Connect to the internet to see this podcast's episodes."} retry={retry} />
        {saved && (
          <button className="btn" onClick={() => toggleFollow(saved)}>
            Unfollow
          </button>
        )}
      </div>
    );

  const source = 'podcast:' + id;
  const episodes = oldest ? data.episodes.slice().reverse() : data.episodes;
  const art = saved?.artwork || podcast.artwork;
  const onFollow = () => {
    const now = toggleFollow({ id, title: podcast.title, author: podcast.author, artwork: art, feed: podcast.feed || feedUrl });
    toast(now ? `Following ${podcast.title}` : `Unfollowed ${podcast.title}`);
  };
  return (
    <div className="page podcast-page">
      <Hero
        image={art}
        art={art ? <img src={art} alt="" /> : <div className="cover cover--empty"><Icon name="mic" size={40} /></div>}
        kind="Podcast"
        title={podcast.title}
        meta={
          <span>
            {podcast.author ? podcast.author + ' · ' : ''}
            {data.episodes.length} episode{data.episodes.length === 1 ? '' : 's'}
          </span>
        }
      />
      <div className="action-row pod-actions">
        <button className="btn btn--accent" disabled={!episodes.length} onClick={() => playList(episodes, 0, source)}>
          <Icon name="play" size={16} /> {oldest ? 'Play from the start' : 'Play latest'}
        </button>
        <button className={'btn' + (following ? ' pod-following' : '')} aria-pressed={following} onClick={onFollow}>
          <Icon name={following ? 'check' : 'plus'} size={16} /> {following ? 'Following' : 'Follow'}
        </button>
        {data.episodes.length > 1 && (
          <button className="btn" onClick={() => setOldest(!oldest)} title="Change the order of episodes">
            <Icon name="queue" size={16} /> {oldest ? 'Oldest first' : 'Newest first'}
          </button>
        )}
      </div>
      {podcast.description && (
        <p className={'muted pod-desc' + (more ? ' open' : '')} onClick={() => setMore(!more)}>
          {podcast.description}
        </p>
      )}
      {episodes.length ? <EpisodeList key={String(oldest)} episodes={episodes} source={source} /> : <Empty icon="mic" title="No episodes to play yet" />}
    </div>
  );
}
