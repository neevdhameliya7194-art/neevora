// Community: song libraries published by Neevora listeners. Every song plays
// in Neevora's own player, so it keeps going in the background and with the
// screen locked. Publishers can edit their libraries, add or remove songs.
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { Empty, ErrorState, PageSkeleton, Spinner } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { go } from '../lib/router.js';
import { longDuration, ms } from '../lib/format.js';
import { bumpCommunity, communityApi, communityChanged, communityTrack, coverUrl, hasCommunity } from '../lib/community.js';
import { playList, playShuffled } from '../state/player.js';
import { profile } from '../state/profile.js';
import { askConfirm, askText, openMenu, toast } from '../state/ui.js';
import { addFiles, uploads } from '../state/uploads.js';
import { addSongs, PUBLISH_MAX, publishLibrary, squareCover, tooBig } from '../state/publish.js';

const GENRES = ['Pop', 'Hip-Hop/Rap', 'R&B/Soul', 'Rock', 'Electronic', 'Lo-Fi', 'Indie', 'Acoustic', 'Bollywood', 'Classical', 'Devotional', 'Folk', 'Jazz', 'Instrumental', 'Other'];
const mb = (bytes) => (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0) + ' MB';

/* ---------- Loading (keeps showing the last answer while refreshing) ---------- */
const memo = new Map();
function useCommunity(key, fn) {
  const n = useStore(communityChanged, (s) => s.n);
  const [state, setState] = useState(() => ({ data: memo.get(key) || null, error: null }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    setState((s) => ({ data: memo.get(key) || (s.key === key ? s.data : null), error: null, key }));
    fn().then(
      (data) => {
        memo.set(key, data);
        if (alive) setState({ data, error: null, key });
      },
      (e) => alive && setState((s) => ({ ...s, error: e, key })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n, attempt]);
  return { ...state, loading: !state.data && !state.error, retry: () => setAttempt((a) => a + 1) };
}
export const forgetLibrary = (id) => memo.delete('lib:' + id);

/* ---------- Covers ---------- */
const TINTS = [
  ['#8a3ffc', '#ff4fbf'],
  ['#0ea5e9', '#8a3ffc'],
  ['#f97316', '#e11d74'],
  ['#14b8a6', '#2563eb'],
  ['#a855f7', '#0ea5e9'],
  ['#e11d48', '#7c3aed'],
];
function hash(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}
export function CommunityCover({ lib, preview }) {
  const src = preview || coverUrl(lib);
  if (src) return <img className="ccover" src={src} alt="" loading="lazy" />;
  const [a, b] = TINTS[hash(lib?.id || lib?.name) % TINTS.length];
  const initials = String(lib?.name || '♪')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <div className="ccover ccover--made" style={{ background: `linear-gradient(140deg, ${a}, ${b})` }}>
      <b>{initials}</b>
      <img src="/logo.png" alt="" />
    </div>
  );
}

async function playLibrary(lib, shuffle = false) {
  try {
    const { library, songs } = await communityApi.get(lib.id);
    const tracks = songs.map((s) => communityTrack(library, s));
    if (!tracks.length) return toast('This library has no songs yet');
    (shuffle ? playShuffled : playList)(tracks, 0, 'community:' + lib.id);
  } catch (e) {
    toast(e.message);
  }
}

function LibCard({ lib, mine }) {
  return (
    <a className="card ccard" href={'#/community/' + lib.id}>
      <div className="card-art">
        <CommunityCover lib={lib} />
        {mine && !lib.published && <span className="card-badge">Draft</span>}
        {lib.youtube && <span className="card-badge">YouTube</span>}
        <button
          className="card-play"
          aria-label={`Play ${lib.name}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            playLibrary(lib);
          }}
        >
          <Icon name="play" size={20} />
        </button>
      </div>
      <div className="card-title">{lib.name}</div>
      <div className="card-sub">
        {lib.artist} · {lib.songCount} song{lib.songCount === 1 ? '' : 's'}
      </div>
    </a>
  );
}

/* ---------- Adding song files from this device ---------- */
export function AddSongsButton({ label = 'Add songs', className = 'btn', onAdded, icon = 'upload' }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const pick = async (files) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const { added, skipped } = await addFiles(files, profile.get().name);
      if (added.length) toast(added.length === 1 ? `Added "${added[0].title}"` : `Added ${added.length} songs`);
      if (skipped.length) toast(skipped.length === 1 ? `"${skipped[0].name}" ${skipped[0].why}` : `${skipped.length} files were skipped (not songs, or too big)`);
      onAdded?.(added);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <>
      <button className={className} onClick={() => input.current?.click()} disabled={busy}>
        {busy ? <Spinner size={16} /> : <Icon name={icon} size={16} />} {busy ? 'Adding…' : label}
      </button>
      <input
        ref={input}
        type="file"
        accept="audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.flac"
        multiple
        hidden
        onChange={(e) => pick([...e.target.files])}
      />
    </>
  );
}

/* ---------- Picking which of "Your songs" go into a library ---------- */
function SongPicker({ selected, onChange, exclude = [] }) {
  const songs = useStore(uploads, (s) => s.songs);
  const ready = useStore(uploads, (s) => s.ready);
  const list = songs.filter((s) => !exclude.includes(s.id));
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const usable = list.filter((s) => !tooBig(s));
  const all = usable.length > 0 && usable.every((s) => selected.includes(s.id));
  return (
    <div className="picker">
      <div className="picker-head">
        <span className="muted small">
          {selected.length ? `${selected.length} selected` : list.length ? 'Tap songs to choose them' : ''}
        </span>
        {usable.length > 1 && (
          <button className="link-btn" onClick={() => onChange(all ? [] : usable.map((s) => s.id))}>
            {all ? 'Clear' : 'Select all'}
          </button>
        )}
      </div>
      {!ready ? (
        <div className="skel skel-row" />
      ) : list.length ? (
        <ul className="picker-list">
          {list.map((s) => {
            const big = tooBig(s);
            const on = selected.includes(s.id);
            return (
              <li key={s.id}>
                <button className={'picker-row' + (on ? ' on' : '')} onClick={() => !big && toggle(s.id)} disabled={big} aria-pressed={on}>
                  <span className="picker-check">{on && <Icon name="check" size={16} />}</span>
                  <span className="picker-text">
                    <b>{s.title}</b>
                    <small>{big ? `Too big to publish (over ${PUBLISH_MAX / 1024 / 1024} MB)` : `${s.duration ? ms(s.duration) + ' · ' : ''}${mb(s.size)}`}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="picker-empty muted">{exclude.length ? 'All your songs are already in this library.' : 'No songs yet. Add song files from this device.'}</p>
      )}
      <AddSongsButton label="Add songs from this device" className="btn picker-add" onAdded={(added) => onChange([...selected, ...added.filter((s) => !tooBig(s)).map((s) => s.id)])} />
    </div>
  );
}

/* ---------- Library details: name, artist name, about, genre, cover ---------- */
function CoverPicker({ lib, preview, onPick, onRemove }) {
  const input = useRef(null);
  const has = preview || lib?.cover;
  return (
    <div className="cover-pick">
      <button type="button" className="cover-pick-art" onClick={() => input.current?.click()} aria-label="Choose a cover picture">
        <CommunityCover lib={lib} preview={preview} />
        <span className="cover-pick-tag">
          <Icon name="image" size={16} /> {has ? 'Change' : 'Add cover'}
        </span>
      </button>
      {has && onRemove && (
        <button type="button" className="link-btn small" onClick={onRemove}>
          Remove cover
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            onPick(await squareCover(f));
          } catch (err) {
            toast(err.message);
          }
        }}
      />
    </div>
  );
}

function DetailsFields({ value, onChange }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="details-fields">
      <label className="field">
        <span>Library name</span>
        <input value={value.name} onChange={set('name')} maxLength={60} placeholder="e.g. Late night demos" />
      </label>
      <label className="field">
        <span>Your artist name</span>
        <input value={value.artist} onChange={set('artist')} maxLength={40} placeholder="How listeners will see you" />
      </label>
      <label className="field">
        <span>About (optional)</span>
        <textarea value={value.about} onChange={set('about')} maxLength={500} rows={3} placeholder="Tell listeners about these songs" />
      </label>
      <label className="field">
        <span>Genre (optional)</span>
        <select value={value.genre} onChange={set('genre')}>
          <option value="">No genre</option>
          {GENRES.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Progress({ rows }) {
  return (
    <ul className="up-progress">
      {rows.map((r) => (
        <li key={r.id} className={r.error ? 'bad' : r.done ? 'ok' : ''}>
          <span className="up-progress-title">{r.title}</span>
          <span className="up-progress-state">{r.error ? 'Failed' : r.done ? <Icon name="check" size={16} /> : `${Math.round((r.progress || 0) * 100)}%`}</span>
          <span className="up-progress-bar">
            <i style={{ transform: `scaleX(${r.done ? 1 : r.progress || 0})` }} />
          </span>
          {r.error && <small>{r.error}</small>}
        </li>
      ))}
    </ul>
  );
}
const progressRows = (ids) => ids.map((id) => ({ id, title: uploads.get().songs.find((s) => s.id === id)?.title || 'Song', progress: 0 }));
const updateRow = (setRows) => (p) => setRows((rows) => rows.map((r) => (r.id === p.id ? { ...r, ...p } : r)));

/* ---------- The Community tab ---------- */
// Owner accounts only: add a YouTube channel; its uploads become a Community
// library that the cloud keeps up to date (new uploads appear on their own).
function AddYouTubeChannel() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { idToken } = await import('../lib/firebase.js');
      const token = await idToken();
      if (!token) throw new Error('Please sign in again');
      const r = await communityApi.addYouTube(token, text.trim());
      setText('');
      bumpCommunity();
      toast(r.added ? `Added ${r.library.name}: ${r.songs} songs. New uploads will appear automatically.` : `${r.library.name} is up to date: ${r.songs} songs`);
      go('/community/' + r.library.id);
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="join-form yt-channel-form" onSubmit={add}>
      <Icon name="video" size={20} />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Owner only: paste a YouTube channel link" aria-label="YouTube channel link" inputMode="url" />
      <button className="btn" type="submit" disabled={!text.trim() || busy}>
        {busy ? 'Adding…' : 'Add channel'}
      </button>
    </form>
  );
}

export function Community() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  const viewer = useStore(profile, (p) => p.id);
  const isOwner = useStore(profile, (p) => Boolean(p.account?.owner));
  const all = useCommunity(hasCommunity() ? 'list:' + term : null, () => communityApi.list(term));
  const mine = useCommunity(hasCommunity() && viewer ? 'mine:' + viewer : null, () => communityApi.mine());
  const myLibs = mine.data?.libraries || [];
  const myIds = new Set(myLibs.map((l) => l.id));
  const others = (all.data?.libraries || []).filter((l) => term || !myIds.has(l.id));

  if (!hasCommunity()) return <Empty icon="wave" title="Community libraries need the Neevora cloud" />;
  return (
    <div className="page community">
      <header className="community-hero">
        <div>
          <span className="badge badge--free">Background play</span>
          <h1>Community</h1>
          <p className="muted">Songs made and shared by Neevora listeners. Publish your own for everyone to hear.</p>
        </div>
        <button className="btn btn--accent" onClick={() => go('/publish')}>
          <Icon name="upload" size={16} /> Publish your songs
        </button>
      </header>

      {isOwner && <AddYouTubeChannel />}

      <label className="community-search">
        <Icon name="search" size={18} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search libraries, artists or songs" aria-label="Search community libraries" />
      </label>

      {!term && myLibs.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Your libraries</h2>
          </div>
          <div className="lib-grid ccards">
            {myLibs.map((l) => (
              <LibCard key={l.id} lib={l} mine />
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2>{term ? `Results for “${term}”` : 'From the community'}</h2>
        </div>
        {all.loading ? (
          <div className="lib-grid ccards">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="skel skel-card" />
            ))}
          </div>
        ) : all.error && !all.data ? (
          <ErrorState message={all.error.message} retry={all.retry} />
        ) : others.length ? (
          <div className="lib-grid ccards">
            {others.map((l) => (
              <LibCard key={l.id} lib={l} mine={myIds.has(l.id)} />
            ))}
          </div>
        ) : term ? (
          <Empty icon="search" title="Nothing found">
            Try another name.
          </Empty>
        ) : (
          <Empty icon="music" title={myLibs.length ? 'Yours are the first!' : 'No libraries yet'}>
            {myLibs.length ? 'When other listeners publish their songs, they appear here.' : 'Be the first to publish your songs for everyone on Neevora.'}
          </Empty>
        )}
      </section>
      <p className="muted small community-note">
        Everything here is shared by listeners, who confirm the songs are their own. See something that isn't theirs? Open the library and tap <b>Report</b>.
      </p>
    </div>
  );
}

/* ---------- One library ---------- */
export function CommunityLibrary({ id }) {
  const { data, error, loading, retry } = useCommunity('lib:' + id, () => communityApi.get(id));
  const [panel, setPanel] = useState(null); // 'edit' | 'add' | null
  if (loading) return <PageSkeleton />;
  if (error && !data) {
    return error.status === 404 ? (
      <Empty icon="music" title="This library isn't here anymore">
        It may have been deleted by its artist.{' '}
        <a className="link-accent" href="#/community">
          Back to Community →
        </a>
      </Empty>
    ) : (
      <ErrorState message={error.message} retry={retry} />
    );
  }
  const { library: lib, songs, mine } = data;
  const tracks = songs.map((s) => communityTrack(lib, s));
  const source = 'community:' + lib.id;
  const total = songs.reduce((n, s) => n + (s.duration || 0), 0);

  return (
    <div className="page">
      <Hero
        image={coverUrl(lib)}
        art={<CommunityCover lib={lib} />}
        kind={lib.youtube ? 'YouTube channel · new uploads appear by themselves' : lib.published ? 'Community library' : 'Draft (only you can see it)'}
        title={lib.name}
        meta={
          <span>
            <b>{lib.artist}</b>
            {lib.genre ? ` · ${lib.genre}` : ''} · {songs.length} song{songs.length === 1 ? '' : 's'}
            {total ? `, ${longDuration(total)}` : ''}
          </span>
        }
      />
      {lib.about && <p className="clib-about">{lib.about}</p>}
      <ActionRow
        source={source}
        onPlay={() => (tracks.length ? playList(tracks, 0, source) : toast('No songs yet'))}
        onShuffle={tracks.length > 1 ? () => playShuffled(tracks, source) : null}
      >
        {mine ? (
          <>
            <button className={'btn' + (panel === 'edit' ? ' btn--on' : '')} onClick={() => setPanel(panel === 'edit' ? null : 'edit')}>
              <Icon name="edit" size={16} /> Edit
            </button>
            {!lib.youtube && (
              <button className={'btn' + (panel === 'add' ? ' btn--on' : '')} onClick={() => setPanel(panel === 'add' ? null : 'add')}>
                <Icon name="plus" size={16} /> Add songs
              </button>
            )}
          </>
        ) : (
          <ReportButton lib={lib} />
        )}
      </ActionRow>

      {mine && panel === 'edit' && <EditPanel lib={lib} onClose={() => setPanel(null)} />}
      {mine && panel === 'add' && <AddPanel lib={lib} songs={songs} onClose={() => setPanel(null)} />}

      {mine && !lib.youtube ? (
        <ManageSongs lib={lib} songs={songs} tracks={tracks} source={source} />
      ) : tracks.length ? (
        <TrackList tracks={tracks} source={source} showAlbum={false} />
      ) : (
        <Empty title="No songs yet" />
      )}
    </div>
  );
}

function ReportButton({ lib }) {
  const send = (reason) => async () => {
    try {
      await communityApi.report({ lib: lib.id, reason });
      toast('Thanks — Neevora will take a look');
    } catch (e) {
      toast(e.message);
    }
  };
  return (
    <button
      className="btn btn--quiet"
      onClick={(e) =>
        openMenu(e, [
          { icon: 'user', label: "These songs aren't theirs", onClick: send('not-theirs') },
          { icon: 'close', label: 'Offensive or harmful', onClick: send('offensive') },
          { icon: 'volume-x', label: "Songs don't play", onClick: send('broken') },
        ])
      }
    >
      <Icon name="more" size={16} /> Report
    </button>
  );
}

function EditPanel({ lib, onClose }) {
  const [value, setValue] = useState({ name: lib.name, artist: lib.artist, about: lib.about || '', genre: lib.genre || '' });
  const [cover, setCover] = useState(null); // new picture, or 'remove'
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await communityApi.update(lib.id, value);
      if (cover === 'remove') await communityApi.removeCover(lib.id);
      else if (cover) await communityApi.setCover(lib.id, cover);
      bumpCommunity();
      toast('Saved');
      onClose();
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };
  const del = async () => {
    const ok = await askConfirm({
      title: `Delete “${lib.name}”?`,
      message: 'Its songs will stop playing for everyone. The songs stay on your device in Your Library.',
      confirm: 'Delete library',
      danger: true,
    });
    if (!ok) return;
    try {
      await communityApi.remove(lib.id);
      forgetLibrary(lib.id);
      bumpCommunity();
      toast('Library deleted');
      go('/community');
    } catch (e) {
      toast(e.message);
    }
  };
  const preview = useMemo(() => (cover && cover !== 'remove' ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);
  return (
    <section className="cpanel" aria-label="Edit library">
      <div className="cpanel-grid">
        <CoverPicker lib={cover === 'remove' ? { ...lib, cover: null } : lib} preview={preview} onPick={setCover} onRemove={() => setCover('remove')} />
        <DetailsFields value={value} onChange={setValue} />
      </div>
      <div className="cpanel-actions">
        <button className="btn btn--danger" onClick={del}>
          <Icon name="trash" size={16} /> Delete library
        </button>
        <span className="grow" />
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn--accent" onClick={save} disabled={busy}>
          {busy ? <Spinner size={16} /> : <Icon name="check" size={16} />} Save
        </button>
      </div>
    </section>
  );
}

function AddPanel({ lib, songs, onClose }) {
  const local = useStore(uploads, (s) => s.songs);
  // Songs from this device already in this library.
  const already = local.filter((s) => (s.published || []).some((p) => p.lib === lib.id && songs.some((x) => x.id === p.song))).map((s) => s.id);
  const [selected, setSelected] = useState([]);
  const [rows, setRows] = useState(null);
  const send = async () => {
    setRows(progressRows(selected));
    const { sent, failed } = await addSongs(lib.id, selected, updateRow(setRows));
    if (sent.length) toast(sent.length === 1 ? 'Added 1 song' : `Added ${sent.length} songs`);
    if (!failed.length) onClose();
  };
  return (
    <section className="cpanel" aria-label="Add songs">
      <h3>Add songs to “{lib.name}”</h3>
      {rows ? <Progress rows={rows} /> : <SongPicker selected={selected} onChange={setSelected} exclude={already} />}
      <div className="cpanel-actions">
        <span className="grow" />
        <button className="btn" onClick={onClose}>
          {rows ? 'Close' : 'Cancel'}
        </button>
        {!rows && (
          <button className="btn btn--accent" onClick={send} disabled={!selected.length}>
            <Icon name="upload" size={16} /> Add {selected.length || ''} song{selected.length === 1 ? '' : 's'}
          </button>
        )}
      </div>
    </section>
  );
}

function ManageSongs({ lib, songs, tracks, source }) {
  const [busy, setBusy] = useState(null);
  const rename = async (s) => {
    const title = await askText({ title: 'Rename song', label: 'Song name', value: s.title, confirm: 'Save' });
    if (!title || title === s.title) return;
    try {
      await communityApi.renameSong(s.id, title);
      bumpCommunity();
    } catch (e) {
      toast(e.message);
    }
  };
  const move = async (i, d) => {
    const ids = songs.map((s) => s.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    setBusy('order');
    try {
      await communityApi.reorder(lib.id, ids);
      bumpCommunity();
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(null);
    }
  };
  const remove = async (s) => {
    const last = songs.length === 1 && lib.published;
    const ok = await askConfirm(
      last
        ? {
            title: 'This is the last song',
            message: `If you remove “${s.title}”, the library “${lib.name}” will be deleted too, for everyone. Add another song first if you want to keep it.`,
            confirm: 'Remove and delete library',
            danger: true,
          }
        : { title: `Remove “${s.title}”?`, message: 'It will stop playing for everyone. It stays on your device in Your Library.', confirm: 'Remove', danger: true },
    );
    if (!ok) return;
    setBusy(s.id);
    try {
      const r = await communityApi.removeSong(s.id, last);
      bumpCommunity();
      if (r.libraryDeleted) {
        forgetLibrary(lib.id);
        toast('Song removed and library deleted');
        go('/community');
      } else toast('Song removed');
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(null);
    }
  };

  if (!songs.length) return <Empty title="No songs yet">Use Add songs to put your first song in.</Empty>;
  return (
    <>
      <p className="muted small manage-hint">
        <Icon name="edit" size={14} /> You published this library. Rename, reorder or remove songs below.
        {songs.length === 1 && ' A library needs at least one song.'}
      </p>
      <ol className="manage-list">
        {songs.map((s, i) => (
          <li key={s.id} className={busy === s.id ? 'busy' : ''}>
            <button className="manage-play" aria-label={`Play ${s.title}`} onClick={() => playList(tracks, i, source)}>
              <span>{i + 1}</span>
              <Icon name="play" size={14} />
            </button>
            <span className="manage-text">
              <b>{s.title}</b>
              <small>{ms(s.duration)}</small>
            </span>
            <span className="manage-tools">
              <button className="icon-btn" aria-label={`Rename ${s.title}`} title="Rename" onClick={() => rename(s)}>
                <Icon name="edit" size={17} />
              </button>
              <button className="icon-btn" aria-label="Move up" title="Move up" disabled={i === 0 || busy} onClick={() => move(i, -1)}>
                <Icon name="chevron-down" size={18} className="icon--up" />
              </button>
              <button className="icon-btn" aria-label="Move down" title="Move down" disabled={i === songs.length - 1 || busy} onClick={() => move(i, 1)}>
                <Icon name="chevron-down" size={18} />
              </button>
              <button className="icon-btn manage-del" aria-label={`Remove ${s.title}`} title="Remove" disabled={Boolean(busy)} onClick={() => remove(s)}>
                <Icon name="trash" size={17} />
              </button>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

/* ---------- Publish your songs ---------- */
export function Publish() {
  const name = useStore(profile, (p) => p.name);
  const [selected, setSelected] = useState([]);
  const [value, setValue] = useState({ name: '', artist: name || '', about: '', genre: '' });
  const [cover, setCover] = useState(null);
  const [rights, setRights] = useState(false);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const preview = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  const missing = !selected.length
    ? 'Pick at least one song to publish'
    : value.name.trim().length < 2
      ? 'Give your library a name'
      : value.artist.trim().length < 2
        ? 'Add your artist name'
        : !rights
          ? 'Confirm these are your own songs'
          : null;

  const publish = async () => {
    setError(null);
    setRows(progressRows(selected));
    try {
      const { library, failed } = await publishLibrary({ details: value, cover, songIds: selected }, updateRow(setRows));
      toast(failed.length ? `Published, but ${failed.length} song${failed.length === 1 ? '' : 's'} failed` : 'Published! Everyone on Neevora can listen now');
      go('/community/' + library.id);
    } catch (e) {
      setError(e.message);
    }
  };

  if (rows) {
    return (
      <div className="page publish">
        <h1 className="publish-title">{error ? "Couldn't publish" : 'Publishing…'}</h1>
        <p className="muted">{error || 'Keep Neevora open until your songs are uploaded.'}</p>
        <Progress rows={rows} />
        {error && (
          <div className="cpanel-actions">
            <button className="btn" onClick={() => setRows(null)}>
              Back
            </button>
            <button className="btn btn--accent" onClick={publish}>
              Try again
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="page publish">
      <h1 className="publish-title">Publish your songs</h1>
      <p className="muted">Make a library of your own songs. Everyone on Neevora can find it in Community and listen, even with the screen off.</p>

      <section className="publish-step">
        <h2>
          <span>1</span> Choose songs
        </h2>
        <SongPicker selected={selected} onChange={setSelected} />
      </section>

      <section className="publish-step">
        <h2>
          <span>2</span> Library details
        </h2>
        <div className="cpanel-grid">
          <CoverPicker lib={{ name: value.name || '♪', id: 'new' }} preview={preview} onPick={setCover} onRemove={cover ? () => setCover(null) : null} />
          <DetailsFields value={value} onChange={setValue} />
        </div>
      </section>

      <section className="publish-step">
        <h2>
          <span>3</span> Publish
        </h2>
        <label className="rights">
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
          <span>
            These are <b>my own songs</b>. I made them, or I have the rights to share them. I understand they will be public on Neevora and may be removed if
            they aren't mine.
          </span>
        </label>
        <div className="publish-go">
          <button className="btn btn--accent btn--big" onClick={publish} disabled={Boolean(missing)}>
            <Icon name="upload" size={18} /> Publish {selected.length ? `${selected.length} song${selected.length === 1 ? '' : 's'}` : ''}
          </button>
          {missing && <span className="muted small">{missing}</span>}
        </div>
      </section>
    </div>
  );
}
