import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { Cover, Empty } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { go } from '../lib/router.js';
import { longDuration } from '../lib/format.js';
import { createPlaylist, deletePlaylist, importYtPlaylist, library, renamePlaylist } from '../state/library.js';
import { importSongList, pendingIn } from '../state/songimport.js';
import { spotifyListLink } from '../../core/songlist.js';
import { playList, playShuffled } from '../state/player.js';
import { toast } from '../state/ui.js';
import { uploads, uploadTrack } from '../state/uploads.js';
import { AddSongsButton } from './Community.jsx';
import { PhoneMusicLink } from './PhoneMusic.jsx';
import ShareDialog from '../components/ShareDialog.jsx';
import Modal from '../components/Modal.jsx';
import { canEdit, deleteShared, hasShared, refreshShared } from '../state/shared.js';
import { IS_ANDROID } from '../lib/server.js';
import { SmartCards, SmartDialog } from './SmartPlaylist.jsx';

const LIKED_GRADIENT = 'linear-gradient(135deg,#8a3ffc,#ff4fbf)';

export function Library() {
  const liked = useStore(library, (s) => s.liked);
  const playlists = useStore(library, (s) => s.playlists);
  const recent = useStore(library, (s) => s.recent);
  const [smartOpen, setSmartOpen] = useState(false);

  return (
    <div className="page">
      <div className="section-head page-title">
        <h1>Your Library</h1>
        <div className="lib-head-actions">
          <button className="btn" onClick={() => setSmartOpen(true)} title="A playlist that fills itself from a rule">
            <span aria-hidden="true">✦</span> Smart playlist
          </button>
          <button className="btn" onClick={() => go('/playlist/' + createPlaylist())}>
            <Icon name="plus" size={16} /> New playlist
          </button>
        </div>
      </div>
      {smartOpen && <SmartDialog onClose={() => setSmartOpen(false)} />}

      <div className="lib-grid">
        <a className="lib-liked" href="#/liked" style={{ background: LIKED_GRADIENT }}>
          <div className="lib-liked-preview">
            {liked.slice(0, 4).map((t) => (
              <span key={t.id}>
                {t.title} <em>· {t.artist}</em>
              </span>
            ))}
          </div>
          <h2>Liked Songs</h2>
          <p>{liked.length} liked songs</p>
        </a>
        {playlists.map((p) => (
          <a key={p.id} className="card" href={'#/playlist/' + p.id}>
            <div className="card-art">
              <Cover tracks={p.tracks} />
            </div>
            <div className="card-title">{p.name}</div>
            <div className="card-sub">{p.tracks.length} songs</div>
          </a>
        ))}
        <SmartCards />
        <button className="card card--new" onClick={() => go('/playlist/' + createPlaylist())}>
          <div className="card-art">
            <Icon name="plus" size={40} />
          </div>
          <div className="card-title">Create playlist</div>
        </button>
      </div>

      <div className="discover-tiles">
        <a className="focus-tile" href="#/capsules">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#f08c00,#8a3ffc)' }}>
            <Icon name="clock" size={22} />
          </span>
          <span>
            <b>Time Capsules</b>
            <small>Playlists and notes for the future</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
        <a className="focus-tile" href="#/vault">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#343a40,#5f3dc4)' }}>
            <Icon name="star" size={22} />
          </span>
          <span>
            <b>Private Vault</b>
            <small>Encrypted playlists, private listening</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
        <a className="focus-tile" href="#/memory">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#c2255c,#f08c00)' }}>
            <Icon name="refresh" size={22} />
          </span>
          <span>
            <b>Memory Lane</b>
            <small>Songs from your own past</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
        <a className="focus-tile" href="#/recap">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#8a3ffc,#ff4fbf)' }}>
            <Icon name="chart" size={22} />
          </span>
          <span>
            <b>Your music recap</b>
            <small>Your month and year in music</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
        <a className="focus-tile" href="#/downloads">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#0ca678,#1c7ed6)' }}>
            <Icon name="download" size={22} />
          </span>
          <span>
            <b>Downloads</b>
            <small>Songs that play without internet</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
        <a className="focus-tile" href="#/together">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#d935c6,#f08c00)' }}>
            <Icon name="users" size={22} />
          </span>
          <span>
            <b>Listen together</b>
            <small>Same song, same moment, with friends</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
        {IS_ANDROID && (
          <a className="focus-tile" href="#/alarm">
            <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#f59f00,#e8590c)' }}>
              <Icon name="alarm" size={22} />
            </span>
            <span>
              <b>Wake up to music</b>
              <small>An alarm that plays your songs</small>
            </span>
            <Icon name="chevron-right" size={18} />
          </a>
        )}
      </div>

      <PhoneMusicLink />

      <YourSongs />

      <AddYouTubePlaylist />
      <ImportSongList />

      {hasShared() && <JoinByLink />}

      {recent.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Recently played</h2>
          </div>
          <TrackList tracks={recent.slice(0, 20)} source="recent" />
        </section>
      )}
    </div>
  );
}

export function Liked() {
  const liked = useStore(library, (s) => s.liked);
  const total = liked.reduce((sum, t) => sum + t.duration, 0);
  return (
    <div className="page">
      <Hero
        art={<Cover gradient={LIKED_GRADIENT} icon="heart-fill" />}
        kind="Playlist"
        title="Liked Songs"
        meta={<span>{liked.length} songs{liked.length ? `, ${longDuration(total)}` : ''}</span>}
      />
      {liked.length ? (
        <>
          <ActionRow source="liked" onPlay={() => playList(liked, 0, 'liked')} onShuffle={() => playShuffled(liked, 'liked')} />
          <TrackList tracks={liked} source="liked" />
        </>
      ) : (
        <Empty icon="heart" title="Songs you like will appear here">
          Tap the heart on any song to save it.
        </Empty>
      )}
    </div>
  );
}

export function Playlist({ id }) {
  const playlist = useStore(library, (s) => s.playlists.find((p) => p.id === id));
  const [editing, setEditing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const field = useRef(null);
  useEffect(() => {
    if (editing) field.current?.select();
  }, [editing]);
  // A shared playlist: fresh songs from the cloud now, and every 20 seconds while it's open.
  const isShared = Boolean(playlist?.shared);
  useEffect(() => {
    if (!isShared) return;
    refreshShared(id);
    const t = setInterval(() => document.visibilityState === 'visible' && refreshShared(id), 20000);
    return () => clearInterval(t);
  }, [id, isShared]);

  if (!playlist) return <Empty title="This playlist doesn't exist anymore" />;
  const source = 'playlist:' + id;
  const total = playlist.tracks.reduce((sum, t) => sum + t.duration, 0);
  const save = () => {
    renamePlaylist(id, field.current.value);
    setEditing(false);
  };
  const sh = playlist.shared;
  const member = Boolean(sh && !sh.owner);
  const editable = !sh || canEdit(playlist);

  return (
    <div className="page">
      <Hero
        image={playlist.tracks[0]?.artwork}
        art={<Cover tracks={playlist.tracks} />}
        kind={sh ? (sh.gone ? 'Shared playlist (deleted by its owner)' : member ? 'Shared with you' : 'Shared playlist') : playlist.yt ? 'From your YouTube' : playlist.imported ? (playlist.imported.from === 'spotify' ? 'From Spotify' : 'Imported playlist') : 'Playlist'}
        title={playlist.name}
        titleSlot={
          editing && !member ? (
            <form
              className="rename"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
            >
              <input ref={field} defaultValue={playlist.name} aria-label="Playlist name" maxLength={80} onBlur={save} />
            </form>
          ) : (
            <h1 className={'hero-title' + (member ? '' : ' hero-title--edit')} title={member ? undefined : 'Click to rename'} onClick={() => !member && setEditing(true)}>
              {playlist.name}
            </h1>
          )
        }
        meta={
          <span>
            {playlist.tracks.length} songs{playlist.tracks.length ? `, ${longDuration(total)}` : ''}
            {sh && !sh.gone ? (editable ? ' · everyone with the link can add songs' : ' · listen only') : ''}
          </span>
        }
      />
      <ActionRow
        source={source}
        onPlay={() => (playlist.tracks.length ? playList(playlist.tracks, 0, source) : toast('Add some songs first'))}
        onShuffle={playlist.tracks.length ? () => playShuffled(playlist.tracks, source) : null}
      >
        {hasShared() && !sh?.gone && (
          <button className="icon-btn icon-btn--lg" title="Share with friends (QR code)" aria-label="Share playlist" onClick={() => setSharing(true)}>
            <Icon name="users" size={22} />
          </button>
        )}
        {playlist.yt && (
          <button
            className="icon-btn icon-btn--lg"
            title="Get the latest songs from YouTube"
            aria-label="Refresh from YouTube"
            onClick={async () => {
              try {
                const r = await importYtPlaylist(playlist.yt.id);
                toast(`Updated from YouTube: ${r.count} songs`);
              } catch (e) {
                toast(e.message);
              }
            }}
          >
            <Icon name="refresh" size={22} />
          </button>
        )}
        {!member && (
          <button className="icon-btn icon-btn--lg" title="Rename" aria-label="Rename playlist" onClick={() => setEditing(true)}>
            <Icon name="edit" size={22} />
          </button>
        )}
        <button
          className="icon-btn icon-btn--lg"
          title={member ? 'Remove from Your Library' : 'Delete playlist'}
          aria-label={member ? 'Remove from Your Library' : 'Delete playlist'}
          onClick={async () => {
            const msg = member
              ? `Remove "${playlist.name}" from Your Library? It stays shared for everyone else.`
              : sh
                ? `Delete "${playlist.name}" for everyone it's shared with? This can't be undone.`
                : `Delete "${playlist.name}"? This can't be undone.`;
            if (!confirm(msg)) return;
            try {
              if (sh && !member) await deleteShared(playlist);
            } catch (e) {
              return toast(e.message);
            }
            deletePlaylist(id);
            go('/library');
            toast(member ? 'Removed from Your Library' : 'Playlist deleted');
          }}
        >
          <Icon name="trash" size={22} />
        </button>
      </ActionRow>
      {pendingIn(playlist) > 0 && (
        <p className="note import-progress">
          Finding your songs in Neevora… {playlist.tracks.length - pendingIn(playlist)} of {playlist.tracks.length} done. You can play them already; keep Neevora open to finish.
        </p>
      )}
      {playlist.tracks.length ? (
        <TrackList tracks={playlist.tracks} source={source} playlistId={editable ? id : null} />
      ) : (
        <Empty icon="search" title="Let's find something for your playlist">
          Search for songs, then use the ⋯ menu → Add to playlist.
          {sh && ' Friends with the link can add songs too.'}
          <br />
          <a className="link-accent" href="#/search">
            Go to Search →
          </a>
        </Empty>
      )}
      {sharing && <ShareDialog playlist={playlist} onClose={() => setSharing(false)} />}
    </div>
  );
}

// Import a song list: from Spotify (copied songs or an export), Apple Music,
// any app, or typed. It becomes a playlist; Neevora finds each song (state/songimport.js).
const NL = String.fromCharCode(10);
const PLACEHOLDER = ['Paste songs here', 'Kesariya - Arijit Singh', 'https://open.spotify.com/track/…'].join(NL);
const SPOTIFY_SONG = new RegExp('open[.]spotify[.]com/(?:intl-[a-z-]+/)?track/|spotify:track:');
function ImportSongList() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('neevora:song-list', show);
    return () => window.removeEventListener('neevora:song-list', show);
  }, []);
  const load = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) return toast('That file is too big for a song list');
    setText(await file.text());
    if (!name) setName(file.name.replace(/.(csv|txt|tsv)$/i, '').replace(/[_-]+/g, ' ').slice(0, 80));
  };
  const add = () => {
    try {
      const r = importSongList(text, name);
      toast(`Added ${r.count} songs${r.more ? ' (the first 500)' : ''}. Neevora is finding them now.`);
      setOpen(false);
      setText('');
      setName('');
      go('/playlist/' + r.id);
    } catch (err) {
      toast(err.message);
    }
  };
  return (
    <>
      <button className="join-form song-list-open" onClick={() => setOpen(true)}>
        <Icon name="queue" size={20} />
        <span>
          <b>Import a song list</b>
          <small>From Spotify, Apple Music or any app</small>
        </span>
        <Icon name="chevron-right" size={18} />
      </button>
      {open && (
        <Modal onClose={() => setOpen(false)} className="song-list-dialog" label="Import a song list">
            <h2>Import a song list</h2>
            <details className="song-list-help" open>
              <summary>From Spotify</summary>
              <ol>
                <li>
                  <b>On a computer:</b> open the playlist in Spotify, click one song, press <kbd>Ctrl</kbd>+<kbd>A</kbd> (<kbd>⌘</kbd>+<kbd>A</kbd> on Mac), then <kbd>Ctrl</kbd>+<kbd>C</kbd>, and paste below.
                </li>
                <li>
                  <b>On a phone:</b> export the playlist as a CSV file with a free tool like Exportify, then pick the file below.
                </li>
              </ol>
            </details>
            <p className="muted small">Any list works too: one song per line, like “Kesariya - Arijit Singh”, or a CSV from Apple Music or another app.</p>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder={PLACEHOLDER} aria-label="Song list" />
            <div className="song-list-row">
              <label className="btn">
                <Icon name="upload" size={16} /> Pick a file
                <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" onChange={load} hidden />
              </label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Playlist name" maxLength={80} aria-label="Playlist name" />
            </div>
            <div className="dialog-actions">
              <button className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn btn--accent" disabled={!text.trim()} onClick={add}>
                Import
              </button>
            </div>
        </Modal>
      )}
    </>
  );
}

// Paste a link to one of your own YouTube playlists: its songs are copied into Your Library.
function AddYouTubePlaylist() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (spotifyListLink(text)) {
        setText('');
        window.dispatchEvent(new CustomEvent('neevora:song-list'));
        return toast("Spotify doesn't let other apps read its playlists. Copy the songs instead: see “Import a song list”.");
      }
      if (SPOTIFY_SONG.test(text) || text.trim().includes(NL)) {
        const r = importSongList(text);
        setText('');
        toast(`Added to Your Library: ${r.count} songs. Neevora is finding them now.`);
        return go('/playlist/' + r.id);
      }
      const r = await importYtPlaylist(text);
      setText('');
      toast(r.updated ? `Playlist updated: ${r.count} songs` : `Added to Your Library: ${r.count} songs`);
      go('/playlist/' + r.id);
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="join-form yt-import" onSubmit={add}>
      <Icon name="video" size={20} />
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste a YouTube or Spotify playlist link"
        aria-label="YouTube playlist, Mix or song link, or Spotify playlist or album link"
        inputMode="url"
      />
      <button className="btn" type="submit" disabled={!text.trim() || busy}>
        {busy ? 'Adding…' : 'Add'}
      </button>
    </form>
  );
}

// Paste a shared playlist link (or open one from a QR code with the phone camera).
function JoinByLink() {
  const [text, setText] = useState('');
  const join = (e) => {
    e.preventDefault();
    const m = /join\/([a-f0-9]{10})(?:\?k=|\/)?([a-f0-9]{32})?/.exec(text.trim());
    if (!m) return toast("That isn't a Neevora shared playlist link");
    go('/join/' + m[1] + (m[2] ? '/' + m[2] : ''));
  };
  return (
    <form className="join-form" onSubmit={join}>
      <Icon name="users" size={20} />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Got a shared playlist link? Paste it here" aria-label="Shared playlist link" />
      <button className="btn" type="submit" disabled={!text.trim()}>
        Join
      </button>
    </form>
  );
}

// Song files the listener added from this device. They play in the background,
// and can be published to everyone as a community library.
function YourSongs() {
  const songs = useStore(uploads, (s) => s.songs);
  const ready = useStore(uploads, (s) => s.ready);
  const [more, setMore] = useState(false);
  if (!ready) return null;
  const tracks = songs.map(uploadTrack);
  return (
    <section className="section your-songs">
      <div className="section-head">
        <h2>
          Your songs <span className="badge badge--free">Background play</span>
        </h2>
        <div className="your-songs-actions">
          <AddSongsButton label="Add songs" />
          {songs.length > 0 && (
            <a className="btn btn--accent" href="#/publish">
              <Icon name="users" size={16} /> Publish
            </a>
          )}
        </div>
      </div>
      {songs.length ? (
        <>
          <TrackList tracks={more ? tracks : tracks.slice(0, 8)} source="uploads" showAlbum={false} header={false} />
          {tracks.length > 8 && (
            <button className="link-btn more" onClick={() => setMore(!more)}>
              {more ? 'Show less' : `Show all ${tracks.length}`}
            </button>
          )}
        </>
      ) : (
        <div className="your-songs-empty">
          <Icon name="music" size={28} />
          <div>
            <b>Add your own songs</b>
            <p className="muted small">
              Pick song files from this device. They play here even with the screen off, and you can publish them to <a href="#/community">Community</a> for
              everyone.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
