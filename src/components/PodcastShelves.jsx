// Small ways into Podcasts & talks from other pages (Home, Search). The page
// itself (src/pages/Podcasts.jsx) loads only when it's opened.
import Icon from './Icon.jsx';
import { Card, Shelf } from './Card.jsx';
import { api, useApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { playList } from '../state/player.js';
import { podcasts } from '../state/podcasts.js';
import { toast } from '../state/ui.js';

// "#/podcast/<id>?feed=<rss>": the feed rides along so the page can open at once
// (shows from Apple's chart come without one; the page looks it up).
export const podcastPath = (p) => '/podcast/' + encodeURIComponent(p.id) + (p.feed ? '?feed=' + encodeURIComponent(p.feed) : '');

// Play a show from its newest episode.
export async function playPodcast(p) {
  try {
    const r = await api.podcastFeed({ feed: p.feed, id: p.id });
    if (!r.episodes?.length) return toast('This podcast has no episodes to play');
    playList(r.episodes, 0, 'podcast:' + p.id);
  } catch (e) {
    toast(e.message || "Couldn't open this podcast");
  }
}

export function PodcastCard({ p }) {
  return <Card to={podcastPath(p)} image={p.artwork} title={p.title} subtitle={p.author || 'Podcast'} onPlay={() => playPodcast(p)} />;
}

export function FollowedShelf({ title = 'Podcasts you follow' }) {
  const follows = useStore(podcasts, (s) => s.follows);
  if (!follows.length) return null;
  return (
    <Shelf title={title}>
      {follows.map((p) => (
        <PodcastCard key={p.id} p={p} />
      ))}
    </Shelf>
  );
}

/* ---------- Home ---------- */
export function PodcastsHome() {
  const count = useStore(podcasts, (s) => s.follows.length);
  return (
    <>
      <a className="focus-tile" href="#/podcasts">
        <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#d935c6,#e8590c)' }}>
          <Icon name="mic" size={22} />
        </span>
        <span>
          <b>Podcasts &amp; talks</b>
          <small>{count ? `${count} podcast${count === 1 ? '' : 's'} you follow · stories, spiritual talks, comedy…` : 'Stories, horror, spiritual talks, motivation, comedy…'}</small>
        </span>
        <Icon name="chevron-right" size={18} />
      </a>
      <FollowedShelf />
    </>
  );
}

/* ---------- Search results ---------- */
export function PodcastResults({ q }) {
  const term = q.trim();
  const { data } = useApi(term.length >= 3 ? 'podsearch:' + term.toLowerCase() : null, () => api.podcastSearch(term));
  const list = data?.podcasts || [];
  if (!list.length) return null;
  return (
    <Shelf
      title="Podcasts"
      action={
        <a className="link-btn" href={'#/podcasts?q=' + encodeURIComponent(term)}>
          Show all
        </a>
      }
    >
      {list.slice(0, 12).map((p) => (
        <PodcastCard key={p.id} p={p} />
      ))}
    </Shelf>
  );
}
