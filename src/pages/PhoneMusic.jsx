import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ActionRow } from '../components/Hero.jsx';
import { Empty, Spinner } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { HAS_PHONE_MUSIC, phoneMusic, scanPhone } from '../state/local.js';
import { playList, playShuffled } from '../state/player.js';
import { normText } from '../../core/moods.js';

const SORTS = [
  ['added', 'Recently added'],
  ['title', 'Title'],
  ['artist', 'Artist'],
  ['album', 'Album'],
];
const PAGE = 100;

export default function PhoneMusic() {
  const st = useStore(phoneMusic);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState('added');
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    scanPhone();
  }, []);

  const list = useMemo(() => {
    const f = normText(filter);
    let out = f ? st.songs.filter((t) => normText(`${t.title} ${t.artist} ${t.album}`).includes(f)) : st.songs.slice();
    if (sort !== 'added') out.sort((a, b) => String(a[sort]).localeCompare(String(b[sort]), undefined, { sensitivity: 'base' }));
    return out;
  }, [st.songs, filter, sort]);
  const formats = useMemo(() => {
    const m = new Map();
    for (const t of st.songs) m.set(t.format, (m.get(t.format) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [st.songs]);

  if (!HAS_PHONE_MUSIC) {
    return (
      <div className="page">
        <h1 className="page-title">On this phone</h1>
        <Empty icon="music" title="Songs stored on your phone play in the Neevora Android app">
          Here you can add song files from this device in <a href="#/library">Your Library → Your songs</a>.
        </Empty>
      </div>
    );
  }

  const source = 'phone';
  return (
    <div className="page phone-music">
      <div className="section-head page-title">
        <h1>
          On this phone <span className="badge badge--free">Offline · Background play</span>
        </h1>
        {st.status === 'ready' && (
          <button className="btn" onClick={() => scanPhone()} aria-label="Look for new songs">
            <Icon name="repeat" size={16} /> Refresh
          </button>
        )}
      </div>

      {(st.status === 'idle' || st.status === 'denied' || st.status === 'asking') && (
        <div className="panel phone-ask">
          <Icon name="music" size={28} />
          <div>
            <b>Play the music files on your phone</b>
            <p className="muted small">
              MP3, FLAC, M4A, OGG and WAV songs you already have play right here, with no internet and with the screen off. Neevora only reads your music; nothing is
              copied or uploaded.
            </p>
            {st.status === 'denied' && (
              <p className="small warn">
                Neevora isn't allowed to read your music yet. Press the button, or allow <b>Music and audio</b> for Neevora in Android Settings → Apps → Neevora → Permissions.
              </p>
            )}
            <button className="btn btn--accent" onClick={() => scanPhone({ ask: true })} disabled={st.status === 'asking'}>
              {st.status === 'asking' ? <Spinner size={16} /> : <Icon name="check" size={16} />} Allow access to music
            </button>
          </div>
        </div>
      )}

      {st.status === 'scanning' && (
        <div className="muted phone-scan">
          <Spinner size={18} /> Looking for songs on this phone…
        </div>
      )}
      {st.status === 'error' && <p className="warn">{st.error}</p>}

      {st.status === 'ready' && !st.songs.length && (
        <Empty icon="music" title="No songs found on this phone">
          Copy MP3 or FLAC files into the phone's Music or Download folder, then press Refresh.
        </Empty>
      )}

      {st.songs.length > 0 && (
        <>
          <p className="muted small">
            {st.songs.length} song{st.songs.length === 1 ? '' : 's'} · {formats.map(([f, n]) => `${n} ${f}`).join(' · ')}
          </p>
          <ActionRow source={source} onPlay={() => playList(list, 0, source)} onShuffle={() => playShuffled(list, source)} />
          <div className="phone-tools">
            <label className="phone-filter">
              <Icon name="search" size={16} />
              <input value={filter} onChange={(e) => (setFilter(e.target.value), setShown(PAGE))} placeholder="Filter songs, artists, albums" aria-label="Filter songs" />
            </label>
            <span className="select-wrap">
              <select className="select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">
                {SORTS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" size={16} />
            </span>
          </div>
          <TrackList tracks={list.slice(0, shown)} source={source} />
          {list.length > shown && (
            <button className="link-btn more" onClick={() => setShown(shown + PAGE)}>
              Show more ({list.length - shown} left)
            </button>
          )}
        </>
      )}
    </div>
  );
}

// The Library page's link to it.
export function PhoneMusicLink() {
  const count = useStore(phoneMusic, (s) => s.songs.length);
  if (!HAS_PHONE_MUSIC) return null;
  return (
    <a className="phone-link" href="#/phone">
      <span className="phone-link-icon">
        <Icon name="music" size={22} />
      </span>
      <span>
        <b>On this phone</b>
        <small>{count ? `${count} songs · plays offline` : 'Play the MP3 and FLAC files on your phone, offline'}</small>
      </span>
      <Icon name="chevron-right" size={18} />
    </a>
  );
}
