// Home: "New releases for you" (state/releases.js).
import '../mixes.css';
import { Card, Shelf } from './Card.jsx';
import { useStore } from '../lib/store.js';
import { playAlbum } from '../state/actions.js';
import { markSeen, newReleases, releases } from '../state/releases.js';
import { settings } from '../state/settings.js';

const when = (iso) => {
  const at = Date.parse(iso);
  if (at > Date.now()) return 'Out tomorrow';
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const days = Math.ceil((start.getTime() - at) / 86400000);
  return days <= 0 ? 'Out today' : days === 1 ? 'Yesterday' : `${days} days ago`;
};

export default function NewReleasesShelf() {
  const st = useStore(releases);
  const on = useStore(settings, (s) => s.releaseAlerts !== false);
  // The watch itself starts with the app, once signed in (App.jsx).
  const list = on ? newReleases(st) : [];
  if (!list.length) return null;
  return (
    <Shelf title="New releases for you">
      {list.map((a) => (
        <span key={a.id} className="release-card" onClickCapture={() => markSeen(a.id)}>
          <Card
            to={'/album/' + a.id}
            image={a.artwork}
            title={a.title.replace(/ - (Single|EP)$/, '')}
            subtitle={`${a.watchedName || a.artist} · ${/ - Single$/.test(a.title) || a.trackCount === 1 ? 'Single' : / - EP$/.test(a.title) ? 'EP' : 'Album'} · ${when(a.released)}`}
            badge={st.seen[a.id] ? null : 'NEW'}
            onPlay={() => playAlbum(a.id)}
          />
        </span>
      ))}
    </Shelf>
  );
}
