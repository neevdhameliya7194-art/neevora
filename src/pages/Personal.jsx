// Neevora 2.0 personal features: Music Time Capsules, the Private Listening
// Vault and Lyrics Meaning.
import GlidePill from '../components/GlidePill.jsx';
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { Hero, ActionRow } from '../components/Hero.jsx';
import { Cover, Empty, Spinner } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { go } from '../lib/router.js';
import { longDuration } from '../lib/format.js';
import { library } from '../state/library.js';
import { player, playList, playShuffled } from '../state/player.js';
import { askConfirm, askText, toast } from '../state/ui.js';
import { MOODS as CAPSULE_MOODS, capsules, createCapsule, deleteCapsule, exportCapsule, isOpenable, openCapsule, updateCapsule } from '../state/capsules.js';
import { METHOD, createPrivatePlaylist, createVault, deletePrivatePlaylist, deleteVault, exportVault, lock, privateTracks, protectScreen, removeFromPrivate, renamePrivatePlaylist, unlock, vault } from '../state/vault.js';
import { LANGS as MEANING_LANGS, canTranslate, detectLanguage, pairLines, themesOf, translate, translator } from '../state/meaning.js';
import { lyricsFor } from '../state/lyrics.js';

const day = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const inputDate = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/* ======================= Music Time Capsules ======================= */

export function Capsules() {
  const items = useStore(capsules, (c) => c.items);
  const now = Date.now();
  return (
    <div className="page n2">
      <div className="section-head page-title">
        <h1>Time Capsules</h1>
        <a className="btn btn--accent" href="#/capsules/new">
          <Icon name="plus" size={16} /> New capsule
        </a>
      </div>
      <p className="muted page-lead">Seal a playlist and a note for the future: a birthday, the end of college, a year from now. Neevora reminds you when it's time to open it.</p>
      {!items.length ? (
        <Empty icon="clock" title="No time capsules yet">
          Make one from Liked Songs, a playlist or what's playing now.
        </Empty>
      ) : (
        <div className="capsule-grid">
          {items.map((c) => {
            const ready = isOpenable(c, now);
            return (
              <a key={c.id} className={'capsule-card' + (ready ? ' is-ready' : '')} href={'#/capsule/' + c.id}>
                <span className="capsule-seal" aria-hidden="true">
                  <Icon name={ready ? 'music' : 'clock'} size={26} />
                </span>
                <b>{c.title}</b>
                <small>{c.openedAt ? `Opened ${day(c.openedAt)}` : ready ? 'Ready to open' : `Opens ${day(c.opensAt)}`}</small>
                <small className="muted">
                  {c.tracks.length} song{c.tracks.length === 1 ? '' : 's'}
                  {c.mood ? ` · ${c.mood}` : ''}
                </small>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function NewCapsule() {
  const { liked, playlists } = useStore(library);
  const queue = useStore(player, (s) => s.queue);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [mood, setMood] = useState('');
  const [date, setDate] = useState(inputDate(Date.now() + 365 * 86400000));
  const [from, setFrom] = useState(liked.length ? 'liked' : playlists[0] ? 'pl:' + playlists[0].id : 'queue');
  const [error, setError] = useState('');
  const sources = [
    ['liked', `Liked Songs (${liked.length})`, liked],
    ...playlists.map((p) => ['pl:' + p.id, `${p.name} (${p.tracks.length})`, p.tracks]),
    ['queue', `What's in your queue (${queue.length})`, queue],
  ];
  const tracks = sources.find((s) => s[0] === from)?.[2] || [];
  const submit = (e) => {
    e.preventDefault();
    try {
      const opensAt = new Date(date + 'T09:00').getTime();
      const c = createCapsule({ title, note, mood, opensAt, tracks });
      toast('Time capsule sealed');
      go('/capsule/' + c.id);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <div className="page n2">
      <h1 className="page-title">New time capsule</h1>
      <form className="panel capsule-form" onSubmit={submit} noValidate>
        <label className="field">
          <span>Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Songs for future me" />
        </label>
        <label className="field">
          <span>Songs from</span>
          <select className="select" value={from} onChange={(e) => setFrom(e.target.value)}>
            {sources.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Open on</span>
          <input type="date" value={date} min={inputDate(Date.now() + 86400000)} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          <span>A note to your future self (optional)</span>
          <textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Where you are, what these songs mean right now…" />
        </label>
        <div className="field">
          <span>Theme (optional)</span>
          <div className="chips">
            {CAPSULE_MOODS.map((m) => (
              <button type="button" key={m} className={'chip' + (mood === m ? ' chip--on' : '')} onClick={() => setMood(mood === m ? '' : m)}>
                {m}
              </button>
            ))}
          </div>
        </div>
        {error && (
          <p className="welcome-error" role="alert">
            {error}
          </p>
        )}
        <p className="muted small">Songs are saved by name and artist. When you open the capsule they play from wherever they're available then; a song can disappear from a service over time.</p>
        <button className="btn btn--accent">
          <Icon name="clock" size={16} /> Seal the capsule
        </button>
      </form>
    </div>
  );
}

export function CapsulePage({ id }) {
  const c = useStore(capsules, (s) => s.items.find((x) => x.id === id));
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);
  if (!c) return <Empty icon="clock" title="This capsule isn't here">It may have been deleted.</Empty>;
  const ready = isOpenable(c);
  const days = Math.ceil((c.opensAt - Date.now()) / 86400000);
  const remove = async () => {
    if (!(await askConfirm({ title: `Delete “${c.title}”?`, message: 'The capsule, its note and song list are deleted from this device (and your other devices if Neevora Anywhere is on).', confirm: 'Delete', danger: true }))) return;
    deleteCapsule(c.id);
    go('/capsules');
  };
  const edit = async () => {
    const title = await askText({ title: 'Rename capsule', label: 'Title', value: c.title, confirm: 'Save' });
    if (title) updateCapsule(c.id, { title });
  };
  return (
    <div className="page n2">
      <Hero art={<div className={'journey-art capsule-art' + (ready ? ' is-ready' : '')}><Icon name={ready ? 'music' : 'clock'} size={56} /></div>} kind="Time capsule" title={c.title} meta={<span>Sealed {day(c.created)} · {ready ? (c.openedAt ? `opened ${day(c.openedAt)}` : 'ready to open') : `opens ${day(c.opensAt)}`}</span>} />
      {!ready ? (
        <section className="panel capsule-locked">
          <h2>{days} day{days === 1 ? '' : 's'} to go</h2>
          <p className="muted">
            {c.tracks.length} songs{c.mood ? ` · ${c.mood}` : ''} are waiting. You can open it early if you like.
          </p>
          <div className="row-gap">
            <button
              className="btn"
              onClick={async () => {
                if (await askConfirm({ title: 'Open it early?', message: `It was meant for ${day(c.opensAt)}.`, confirm: 'Open now' })) openCapsule(c.id);
              }}
            >
              Open early
            </button>
            <label className="btn">
              Change date
              <input type="date" className="sr-date" min={inputDate(Date.now() + 86400000)} defaultValue={inputDate(c.opensAt)} onChange={(e) => e.target.value && updateCapsule(c.id, { opensAt: new Date(e.target.value + 'T09:00').getTime() })} />
            </label>
          </div>
        </section>
      ) : (
        <>
          {!c.openedAt && (
            <button className="btn btn--accent capsule-open" onClick={() => openCapsule(c.id)}>
              <Icon name="music" size={16} /> Open the capsule
            </button>
          )}
          {c.openedAt && (
            <>
              {c.note && (
                <blockquote className="capsule-note">
                  <p>{c.note}</p>
                  <cite>You, {day(c.created)}</cite>
                </blockquote>
              )}
              <ActionRow source={'capsule:' + c.id} onPlay={() => playList(c.tracks, 0, 'capsule:' + c.id)} onShuffle={() => playShuffled(c.tracks, 'capsule:' + c.id)} />
              <TrackList tracks={c.tracks} source={'capsule:' + c.id} />
            </>
          )}
        </>
      )}
      <div className="row-gap capsule-tools">
        <button className="btn" onClick={edit}>
          <Icon name="edit" size={16} /> Rename
        </button>
        {c.openedAt && (
          <button className="btn" onClick={() => exportCapsule(c)}>
            <Icon name="download" size={16} /> Export
          </button>
        )}
        <button className="btn btn--danger" onClick={remove}>
          <Icon name="trash" size={16} /> Delete
        </button>
      </div>
    </div>
  );
}

/* ======================= Private Listening Vault ======================= */

function VaultGate() {
  const v = useStore(vault);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      setPass('');
      setPass2('');
    } catch (e) {
      if (!e.cancelled) setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const usesPass = (v.exists ? v.method : METHOD) === 'passphrase';
  return (
    <form
      className="panel vault-gate"
      onSubmit={(e) => {
        e.preventDefault();
        if (!v.exists) {
          if (usesPass && pass !== pass2) return setError("The two passphrases don't match.");
          run(() => createVault(pass));
        } else run(() => unlock(pass));
      }}
    >
      <span className="vault-lock" aria-hidden="true">
        <Icon name="star" size={30} />
      </span>
      <h2>{v.exists ? 'Your Private Vault is locked' : 'Set up your Private Vault'}</h2>
      <p className="muted">
        {usesPass
          ? 'Private playlists, encrypted on this device with a passphrase only you know. Neevora never stores the passphrase, so it can’t be recovered if you forget it.'
          : 'Private playlists, encrypted on this phone and unlocked with your fingerprint, face or screen lock.'}{' '}
        Songs you play from the vault aren't added to your history or recommendations.
      </p>
      {usesPass && (
        <>
          <label className="field">
            <span>Passphrase</span>
            <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete={v.exists ? 'current-password' : 'new-password'} minLength={8} />
          </label>
          {!v.exists && (
            <label className="field">
              <span>Type it again</span>
              <input type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" />
            </label>
          )}
        </>
      )}
      {error && (
        <p className="welcome-error" role="alert">
          {error}
        </p>
      )}
      <button className="btn btn--accent" disabled={busy}>
        {busy ? <Spinner size={16} /> : <Icon name="star" size={16} />} {v.exists ? 'Unlock' : 'Create the vault'}
      </button>
      {v.exists && (
        <button
          type="button"
          className="link-btn"
          onClick={async () => {
            if (await askConfirm({ title: 'Delete the Private Vault?', message: 'All private playlists in it are deleted for good. This can’t be undone.', confirm: 'Delete vault', danger: true })) {
              await deleteVault();
              toast('Private Vault deleted');
            }
          }}
        >
          Forgot how to open it? Delete the vault
        </button>
      )}
    </form>
  );
}

export function Vault() {
  const v = useStore(vault);
  useEffect(() => {
    protectScreen(true);
    return () => protectScreen(false);
  }, []);
  if (!v.open) {
    return (
      <div className="page n2">
        <h1 className="page-title">Private Vault</h1>
        <VaultGate />
      </div>
    );
  }
  const add = async () => {
    const name = await askText({ title: 'New private playlist', label: 'Name', confirm: 'Create' });
    if (name) go('/vault/' + (await createPrivatePlaylist(name)));
  };
  return (
    <div className="page n2">
      <div className="section-head page-title">
        <h1>Private Vault</h1>
        <button className="btn" onClick={lock}>
          <Icon name="close" size={16} /> Lock
        </button>
      </div>
      <p className="muted page-lead">Encrypted on this device. Not synced, not in your history. Add songs from any song's ⋯ menu → Add to Private Vault. It locks itself when you leave Neevora or after 5 idle minutes.</p>
      <div className="lib-grid">
        {v.playlists.map((p) => (
          <a key={p.id} className="card" href={'#/vault/' + p.id}>
            <div className="card-art">
              <Cover tracks={p.tracks} icon="star" />
            </div>
            <div className="card-title">{p.name}</div>
            <div className="card-sub">{p.tracks.length} songs</div>
          </a>
        ))}
        <button className="card card--new" onClick={add}>
          <div className="card-art">
            <Icon name="plus" size={40} />
          </div>
          <div className="card-title">New private playlist</div>
        </button>
      </div>
      <div className="row-gap vault-tools">
        <button
          className="btn"
          onClick={async () => {
            if (await askConfirm({ title: 'Export your vault?', message: 'The file is NOT encrypted: anyone who gets it can read your private playlists. Keep it somewhere safe.', confirm: 'Export' })) exportVault();
          }}
        >
          <Icon name="download" size={16} /> Export
        </button>
        <button
          className="btn btn--danger"
          onClick={async () => {
            if (await askConfirm({ title: 'Delete the Private Vault?', message: 'All private playlists are deleted for good. This can’t be undone.', confirm: 'Delete vault', danger: true })) {
              await deleteVault();
              toast('Private Vault deleted');
            }
          }}
        >
          <Icon name="trash" size={16} /> Delete vault
        </button>
      </div>
    </div>
  );
}

export function VaultPlaylist({ id }) {
  const v = useStore(vault);
  useEffect(() => {
    protectScreen(true);
    return () => protectScreen(false);
  }, []);
  if (!v.open) {
    return (
      <div className="page n2">
        <h1 className="page-title">Private Vault</h1>
        <VaultGate />
      </div>
    );
  }
  const p = v.playlists.find((x) => x.id === id);
  if (!p) return <Empty icon="star" title="This private playlist isn't here" />;
  const tracks = privateTracks(p);
  const total = p.tracks.reduce((s, t) => s + (t.duration || 0), 0);
  return (
    <div className="page n2">
      <Hero art={<Cover tracks={p.tracks} icon="star" />} kind="Private playlist" title={p.name} meta={<span>{p.tracks.length} songs{total ? `, ${longDuration(total)}` : ''} · private listening</span>} />
      <ActionRow source={'vault:' + p.id} onPlay={() => playList(tracks, 0, 'vault:' + p.id)} onShuffle={() => playShuffled(tracks, 'vault:' + p.id)}>
        <button
          className="icon-btn icon-btn--lg"
          title="Rename"
          aria-label="Rename private playlist"
          onClick={async () => {
            const name = await askText({ title: 'Rename', label: 'Name', value: p.name, confirm: 'Save' });
            if (name) renamePrivatePlaylist(p.id, name);
          }}
        >
          <Icon name="edit" size={22} />
        </button>
        <button
          className="icon-btn icon-btn--lg"
          title="Delete"
          aria-label="Delete private playlist"
          onClick={async () => {
            if (await askConfirm({ title: `Delete “${p.name}”?`, confirm: 'Delete', danger: true })) {
              await deletePrivatePlaylist(p.id);
              go('/vault');
            }
          }}
        >
          <Icon name="trash" size={22} />
        </button>
      </ActionRow>
      {tracks.length ? (
        <div className="tracks tracks--no-album" role="list">
          {tracks.map((t, i) => (
            <div key={t.id + i} className="track" role="listitem" onClick={() => playList(tracks, i, 'vault:' + p.id)}>
              <span className="track-num">
                <span className="track-idx">{i + 1}</span>
              </span>
              <span className="track-main">
                {t.artwork && <img className="track-art" src={t.artwork} alt="" loading="lazy" />}
                <span className="track-text">
                  <span className="track-title">{t.title}</span>
                  <span className="track-sub">{t.artist}</span>
                </span>
              </span>
              <span className="track-time">
                <button
                  className="icon-btn"
                  aria-label={`Remove ${t.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFromPrivate(p.id, i);
                  }}
                >
                  <Icon name="trash" size={16} />
                </button>
              </span>
              <span className="track-more" />
            </div>
          ))}
        </div>
      ) : (
        <Empty icon="star" title="Nothing here yet">
          Use any song's ⋯ menu → Add to Private Vault.
        </Empty>
      )}
    </div>
  );
}

/* ======================= Lyrics Meaning ======================= */

export function Meaning() {
  const current = useStore(player, (s) => s.queue[s.index]);
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState('side');
  const box = useRef(null);
  const tool = translator();

  const useSongLyrics = async () => {
    setError('');
    try {
      const r = await lyricsFor(current);
      const words = r?.plain || (r?.lines || []).map((l) => l.text).join('\n');
      if (!words) return setError("Neevora doesn't have lyrics for this song. Paste your own instead.");
      setText(words);
    } catch {
      setError("Couldn't load this song's lyrics. Paste your own instead.");
    }
  };

  const explain = async () => {
    const t = text.trim();
    if (t.length < 10) return setError('Paste or type a few lines first.');
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const lang = await detectLanguage(t);
      let translated = null;
      let note = null;
      if (lang.lang !== 'en' && canTranslate(lang.lang)) {
        try {
          translated = await translate(t, lang.lang, 'en');
        } catch (e) {
          note = e.message;
        }
      } else if (lang.lang === 'pa') note = "Punjabi translation isn't available for free on this device yet. Themes below come from the Punjabi words themselves.";
      else if (lang.lang === 'hi-Latn') note = 'Hindi written in English letters can’t be translated reliably on this device. Themes below come from the words themselves.';
      else if (lang.lang !== 'en' && !tool) note = 'Translation needs the Neevora Android app (or a browser with a built-in translator).';
      setResult({ lang, translated, note, themes: themesOf(t, translated) });
    } catch (e) {
      setError(e.message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page n2">
      <h1 className="page-title">Lyrics Meaning</h1>
      <p className="muted page-lead">Paste lyrics you have (or use the lyrics Neevora shows for the song playing) to see the language, the themes, and an English translation where this device can make one for free.</p>
      <section className="panel meaning-input">
        <label className="field">
          <span>Lyrics</span>
          <textarea ref={box} rows={8} value={text} onChange={(e) => setText(e.target.value.slice(0, 6000))} placeholder="Paste or type lyrics here…" />
        </label>
        <div className="row-gap">
          <button className="btn btn--accent" disabled={busy} onClick={explain}>
            {busy ? <Spinner size={16} /> : <Icon name="star" size={16} />} Explain
          </button>
          {current && (
            <button className="btn" onClick={useSongLyrics}>
              <Icon name="music" size={16} /> Use “{current.title.slice(0, 28)}”
            </button>
          )}
          {text && (
            <button className="btn" onClick={() => (setText(''), setResult(null))}>
              Clear
            </button>
          )}
        </div>
        {error && (
          <p className="welcome-error" role="alert">
            {error}
          </p>
        )}
      </section>

      {result && (
        <>
          <section className="panel">
            <h2>Language</h2>
            <p>
              <b>{result.lang.name}</b>{' '}
              <span className="muted small">
                ({result.lang.how === 'script' ? 'from the writing system' : result.lang.how === 'words' ? 'from common words' : `on-device detector${result.lang.confidence ? `, ${Math.round(result.lang.confidence * 100)}% sure` : ''}`})
              </span>
            </p>
          </section>
          <section className="panel">
            <h2>Themes</h2>
            {result.themes.length ? (
              <ul className="theme-list">
                {result.themes.map((th) => (
                  <li key={th.id}>
                    <b>{th.name}</b>
                    <small className="muted"> · words like {th.words.map((w) => `“${w}”`).join(', ')}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No clear theme from Neevora's word lists.</p>
            )}
            <p className="muted small">Found by matching word lists in English, Hindi, Gujarati, Punjabi, Marathi, Tamil and Telugu. A guide to the main ideas, not a full interpretation; songs often mean more than their words.</p>
          </section>
          {(result.translated || result.note) && (
            <section className="panel">
              <div className="section-head">
                <h2>English translation</h2>
                {result.translated && (
                  <div className="segmented" role="radiogroup" aria-label="Show">
                    <GlidePill />
                    {[
                      ['side', 'Side by side'],
                      ['tr', 'English only'],
                    ].map(([v, l]) => (
                      <button key={v} type="button" role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                        {l}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {result.note && <p className="note">{result.note}</p>}
              {result.translated &&
                (view === 'tr' ? (
                  <pre className="meaning-text">{result.translated}</pre>
                ) : (
                  <div className="meaning-pairs">
                    {pairLines(text, result.translated).map((l, i) =>
                      l.original.trim() ? (
                        <div key={i}>
                          <span>{l.original}</span>
                          <span className="muted">{l.translated}</span>
                        </div>
                      ) : (
                        <div key={i} className="meaning-gap" />
                      ),
                    )}
                  </div>
                ))}
              {result.translated && <p className="muted small">Machine translation made on this device ({tool === 'device' ? 'Google ML Kit, free and offline after the first download' : "your browser's built-in translator"}). It can miss poetry, slang and double meanings.</p>}
            </section>
          )}
        </>
      )}
      <p className="muted small">Supported: {Object.values(MEANING_LANGS).join(', ')}.</p>
    </div>
  );
}
