// Neevora 2.0 discovery: Play My Flow, Continue listening, Discovery Dial,
// Music Journeys and Memory Lane.
import { useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { Hero } from '../components/Hero.jsx';
import { Cover, Empty, Spinner } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { api } from '../lib/api.js';
import { LANGS, MOODS } from '../../core/moods.js';
import { settings } from '../state/settings.js';
import { player, playList, togglePlay } from '../state/player.js';
import { flow, playFlow, timeMood } from '../state/flow.js';
import { DIAL_LEVELS, dialLevel } from '../state/familiar.js';
import { DURATIONS, JOURNEYS, STYLES, isFavorite, journeyDef, journeys, progressOf, startJourney, toggleFavorite, endJourney } from '../state/journeys.js';
import { memoryLane } from '../state/memoryLane.js';
import { history } from '../state/history.js';
import { prefLangs } from '../state/recommend.js';
import { syncState, continueRemote, dismissRemote } from '../state/sync.js';
import { capsules } from '../state/capsules.js';

const FLOW_MOODS = ['happy', 'chill', 'romantic', 'energetic', 'focus', 'sad', 'party', 'sleep'];

/* ---------------- Discovery Dial ---------------- */

export function DiscoveryDial({ compact }) {
  const value = useStore(settings, (s) => (Number.isFinite(Number(s.discovery)) ? Number(s.discovery) : 40));
  const level = dialLevel(value);
  return (
    <div className={'dial' + (compact ? ' dial--compact' : '')}>
      <div className="dial-head">
        <b>{level.name}</b>
        <span className="dial-value">{value}%</span>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        step="5"
        value={value}
        onChange={(e) => settings.set({ discovery: Number(e.target.value) })}
        aria-label="Discovery Dial: how adventurous your recommendations are"
        aria-valuetext={`${value}%, ${level.name}`}
        style={{ '--v': value + '%' }}
      />
      <div className="dial-ends" aria-hidden="true">
        <span>Familiar</span>
        <span>Adventure</span>
      </div>
      {!compact && <p className="dial-text">{level.text} New songs make up about {Math.round((0.05 + (value / 100) * 0.85) * 100)}% of Flow and Journeys; mood mixes lean the same way.</p>}
      {!compact && (
        <div className="dial-levels" role="list">
          {DIAL_LEVELS.map((l, i) => (
            <button key={l.name} type="button" role="listitem" className={'chip' + (l === level ? ' chip--on' : '')} onClick={() => settings.set({ discovery: i * 20 + 10 })}>
              {l.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Home: Play My Flow ---------------- */

export function FlowCard() {
  const mood = useStore(flow, (f) => f.mood);
  const onFlow = useStore(player, (s) => s.source === 'flow' && s.index >= 0);
  const playing = useStore(player, (s) => s.playing);
  const discovery = useStore(settings, (s) => s.discovery);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const tm = timeMood();
  const label = mood ? MOODS[mood]?.name : tm ? `${tm.slot.name} · ${MOODS[tm.mood].name}` : 'Your taste';
  const go = async (m) => {
    setBusy(true);
    await playFlow(m === undefined ? {} : { mood: m });
    setBusy(false);
  };
  return (
    <section className="flow-card" aria-label="Neevora Flow">
      <div className="flow-glow" aria-hidden="true" />
      <div className="flow-text">
        <span className="flow-kind">
          <img src="/logo.png" alt="" width="16" height="16" /> Neevora Flow
        </span>
        <h2>{onFlow ? 'Your Flow is playing' : 'Play My Flow'}</h2>
        <p>
          {label} · {dialLevel(discovery).name}
        </p>
      </div>
      <div className="flow-actions">
        <button className="flow-play" disabled={busy} onClick={() => (onFlow ? togglePlay() : go())} aria-label={onFlow && playing ? 'Pause your Flow' : 'Play My Flow'}>
          {busy ? <Spinner size={22} /> : <Icon name={onFlow && playing ? 'pause' : 'play'} size={26} />}
        </button>
        <button className="round-btn" title="Make a new Flow" aria-label="Make a new Flow" disabled={busy} onClick={() => go()}>
          <Icon name="refresh" size={18} />
        </button>
        <button className="round-btn" title="Tune your Flow" aria-label="Tune your Flow" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="settings" size={18} />
        </button>
      </div>
      {open && (
        <div className="flow-tune">
          <div className="chips" role="group" aria-label="Flow mood">
            <button className={'chip' + (!mood ? ' chip--on' : '')} onClick={() => (flow.set({ mood: null }), go(null))}>
              {tm ? `Time of day (${MOODS[tm.mood].name})` : 'No mood'}
            </button>
            {FLOW_MOODS.map((m) => (
              <button key={m} className={'chip' + (mood === m ? ' chip--on' : '')} onClick={() => go(m)}>
                {MOODS[m].name}
              </button>
            ))}
          </div>
          <DiscoveryDial compact />
          <a className="link-btn" href="#/settings?at=recommend">
            Time-of-day moods and more
          </a>
        </div>
      )}
    </section>
  );
}

/* ---------------- Home: continue listening ---------------- */

export function ContinueCard() {
  const s = useStore(player);
  const active = useStore(journeys, (j) => j.active);
  const remote = useStore(syncState, (x) => x.remotePosition);
  const p = progressOf(s, active);
  const t = s.queue[s.index];
  if (p) {
    return (
      <div className="continue-card" style={{ '--jc': active.color }}>
        <span className="focus-tile-icon" style={{ background: active.color }}>
          <Icon name="wave" size={22} />
        </span>
        <span className="continue-text">
          <b>{p.name}</b>
          <small>
            {p.phase?.name} · about {p.minutesLeft} min left
          </small>
          <span className="n2-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.fraction * 100)} aria-label="Journey progress">
            <span style={{ width: p.fraction * 100 + '%' }} />
          </span>
        </span>
        <button className="btn btn--accent" onClick={togglePlay}>
          <Icon name={s.playing ? 'pause' : 'play'} size={16} /> {s.playing ? 'Pause' : 'Continue'}
        </button>
      </div>
    );
  }
  if (remote?.queue?.length) {
    return (
      <div className="continue-card">
        <span className="focus-tile-icon">
          <Icon name="refresh" size={22} />
        </span>
        <span className="continue-text">
          <b>Continue from your other device</b>
          <small>
            {remote.title} · {remote.artist}
          </small>
        </span>
        <button className="btn btn--accent" onClick={continueRemote}>
          <Icon name="play" size={16} /> Play
        </button>
        <button className="icon-btn" aria-label="Dismiss" onClick={dismissRemote}>
          <Icon name="close" size={18} />
        </button>
      </div>
    );
  }
  if (t && !s.playing && !s.mode) {
    return (
      <div className="continue-card">
        {t.artwork ? <img className="continue-art" src={t.artwork} alt="" /> : <span className="focus-tile-icon"><Icon name="music" size={22} /></span>}
        <span className="continue-text">
          <b>Continue listening</b>
          <small>
            {t.title} · {t.artist}
          </small>
        </span>
        <button className="btn btn--accent" onClick={togglePlay}>
          <Icon name="play" size={16} /> Resume
        </button>
      </div>
    );
  }
  return null;
}

/* ---------------- Home: tiles ---------------- */

export function DiscoverTiles() {
  const count = useStore(history, (h) => Object.keys(h.songs).length);
  return (
    <div className="discover-tiles">
      <a className="focus-tile" href="#/journeys">
        <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#1098ad,#5f3dc4)' }}>
          <Icon name="wave" size={22} />
        </span>
        <span>
          <b>Music Journeys</b>
          <small>Playlists that change as they go</small>
        </span>
        <Icon name="chevron-right" size={18} />
      </a>
      <a className="focus-tile" href="#/memory">
        <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#f08c00,#c2255c)' }}>
          <Icon name="clock" size={22} />
        </span>
        <span>
          <b>Memory Lane</b>
          <small>{count ? 'Rediscover songs you loved' : 'Fills up as you listen'}</small>
        </span>
        <Icon name="chevron-right" size={18} />
      </a>
    </div>
  );
}

/* ---------------- Music Journeys ---------------- */

export function Journeys() {
  const favs = useStore(journeys, (j) => j.favorites);
  return (
    <div className="page n2">
      <h1 className="page-title">Music Journeys</h1>
      <p className="muted page-lead">Each journey moves through phases, from one feel to another, sized to the time you have. Skip any song; the journey keeps its shape.</p>
      {favs.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Your favourite journeys</h2>
          </div>
          <div className="journey-grid">
            {favs.map((f) => {
              const d = journeyDef(f.id);
              return d ? <JourneyCard key={f.id} def={d} minutes={f.minutes} /> : null;
            })}
          </div>
        </section>
      )}
      <div className="journey-grid">
        {JOURNEYS.map((d) => (
          <JourneyCard key={d.id} def={d} />
        ))}
      </div>
    </div>
  );
}

function JourneyCard({ def, minutes }) {
  return (
    <a className="journey-card" href={'#/journey/' + def.id} style={{ '--jc': def.color }}>
      <span className="journey-icon">
        <Icon name={def.icon} size={22} />
      </span>
      <b>{def.name}</b>
      <small>{def.blurb}</small>
      <span className="journey-phases" aria-hidden="true">
        {def.phases.map((p) => (
          <span key={p.name} style={{ flex: p.share, opacity: 0.35 + p.energy * 0.13 }} />
        ))}
      </span>
      <small className="journey-min">{minutes || def.minutes} min</small>
    </a>
  );
}

export function JourneyPage({ id }) {
  const def = journeyDef(id);
  const last = useStore(journeys, (j) => j.last?.[id]);
  const active = useStore(journeys, (j) => j.active);
  const fav = useStore(journeys, () => isFavorite(id));
  const s = useStore(player);
  const [minutes, setMinutes] = useState(last?.minutes || def?.minutes || 30);
  const [langs, setLangs] = useState(last?.langs || []);
  const [style, setStyle] = useState(last?.style || '');
  const [busy, setBusy] = useState(false);
  if (!def) return <Empty icon="wave" title="That journey doesn't exist" />;
  const p = progressOf(s, active);
  const mine = p && active.id === id;
  const toggleLang = (l) => setLangs(langs.includes(l) ? langs.filter((x) => x !== l) : [...langs, l].slice(-2));
  return (
    <div className="page n2">
      <Hero
        art={
          <div className="journey-art" style={{ '--jc': def.color }}>
            <Icon name={def.icon} size={56} />
          </div>
        }
        kind="Music Journey"
        title={def.name}
        meta={<span>{def.blurb}</span>}
      />
      <div className="action-row">
        <button
          className="play-big"
          disabled={busy}
          aria-label={mine ? (s.playing ? 'Pause' : 'Continue') : 'Start journey'}
          onClick={async () => {
            if (mine) return togglePlay();
            setBusy(true);
            await startJourney(def, { minutes, langs, style });
            setBusy(false);
          }}
        >
          {busy ? <Spinner size={22} /> : <Icon name={mine && s.playing ? 'pause' : 'play'} size={26} />}
        </button>
        <button className="icon-btn icon-btn--lg" aria-pressed={fav} title={fav ? 'Remove from favourites' : 'Save as a favourite journey'} aria-label={fav ? 'Remove from favourites' : 'Save as a favourite journey'} onClick={() => toggleFavorite(id, { minutes, langs, style })}>
          <Icon name={fav ? 'star-fill' : 'star'} size={24} />
        </button>
        {mine && (
          <button className="btn" onClick={endJourney}>
            End journey
          </button>
        )}
      </div>

      {mine && (
        <section className="panel journey-progress">
          <h2>
            {p.phase?.name} · about {p.minutesLeft} min left
          </h2>
          <span className="n2-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.fraction * 100)} aria-label="Journey progress">
            <span style={{ width: p.fraction * 100 + '%' }} />
          </span>
        </section>
      )}

      <section className="panel">
        <h2>Phases</h2>
        <ol className="phase-list">
          {def.phases.map((ph, i) => (
            <li key={ph.name} className={mine && p.phaseIndex === i ? 'on' : ''}>
              <b>{ph.name}</b>
              <small>
                {Math.round(minutes * ph.share)} min · {ph.moods.map((m) => MOODS[m]?.name).join(', ')} · {['', 'very calm', 'calm', 'easy', 'lively', 'high energy'][ph.energy]}
              </small>
            </li>
          ))}
        </ol>
        <p className="muted small">Energy is estimated from each song's genre and mood words; it's a guide, not a promise about how you'll feel.</p>
      </section>

      <section className="panel">
        <h2>Make it yours</h2>
        <div className="set-row set-row--wide">
          <div className="set-text">
            <span className="set-title">Length</span>
          </div>
          <div className="chips">
            {DURATIONS.map((m) => (
              <button key={m} className={'chip' + (minutes === m ? ' chip--on' : '')} onClick={() => setMinutes(m)}>
                {m} min
              </button>
            ))}
          </div>
        </div>
        <div className="set-row set-row--wide">
          <div className="set-text">
            <span className="set-title">Languages</span>
            <span className="set-hint">{langs.length ? 'Up to two.' : `Your music languages: ${prefLangs().map((l) => LANGS[l]?.name).join(', ')}.`}</span>
          </div>
          <div className="chips">
            {Object.entries(LANGS)
              .slice(0, 8)
              .map(([l, v]) => (
                <button key={l} className={'chip' + (langs.includes(l) ? ' chip--on' : '')} onClick={() => toggleLang(l)}>
                  {v.name}
                </button>
              ))}
          </div>
        </div>
        <div className="set-row set-row--wide">
          <div className="set-text">
            <span className="set-title">Style</span>
          </div>
          <div className="chips">
            {STYLES.map(([v, name]) => (
              <button key={v || 'any'} className={'chip' + (style === v ? ' chip--on' : '')} onClick={() => setStyle(v)}>
                {name}
              </button>
            ))}
          </div>
        </div>
        {mine && <p className="muted small">Changes apply the next time you start this journey.</p>}
      </section>
    </div>
  );
}

/* ---------------- Memory Lane ---------------- */

export function MemoryLane() {
  const songs = useStore(history, (h) => h.songs);
  const priv = useStore(settings, (s) => s.privateSession);
  const data = useMemo(() => memoryLane(), [songs]); // eslint-disable-line react-hooks/exhaustive-deps
  const nothing = !data.lists.length && !data.previous.length && !data.throwback;
  return (
    <div className="page n2">
      <h1 className="page-title">Memory Lane</h1>
      <p className="muted page-lead">Made only from your own listening on this device ({data.total} song{data.total === 1 ? '' : 's'} so far). Clear it any time in Settings → Privacy.</p>
      {priv && <p className="note">Private listening is on: songs you play now aren't added.</p>}
      {nothing ? (
        <Empty icon="clock" title="Your Memory Lane starts here">
          As you listen, Neevora remembers what you love. Come back in a few weeks to rediscover old favourites. Nothing is made up for you.
        </Empty>
      ) : (
        <>
          {data.throwback && <MemoryList list={data.throwback} big />}
          {data.lists.map((l) => (
            <MemoryList key={l.id} list={l} />
          ))}
          {data.previous.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2>Your Previous Top Artists</h2>
              </div>
              <p className="muted small">Artists you played most before the last three months, and much less since.</p>
              <div className="chips">
                {data.previous.map((a) => (
                  <button key={a.artist} className="chip" onClick={() => playList(a.tracks, 0, 'memory:' + a.artist)}>
                    <Icon name="play" size={14} /> {a.artist} · {a.plays} plays
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function MemoryList({ list, big }) {
  const [all, setAll] = useState(false);
  return (
    <section className={'section' + (big ? ' memory-big' : '')}>
      <div className="section-head">
        <div>
          <h2>{list.title}</h2>
          <p className="muted small">{list.text}</p>
        </div>
        <button className="btn btn--accent" onClick={() => playList(list.tracks, 0, 'memory:' + list.id)}>
          <Icon name="play" size={16} /> Play
        </button>
      </div>
      <TrackList tracks={all ? list.tracks : list.tracks.slice(0, 5)} source={'memory:' + list.id} header={false} showAlbum={false} />
      {list.tracks.length > 5 && (
        <button className="link-btn more" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show all ${list.tracks.length}`}
        </button>
      )}
    </section>
  );
}

// A cover for Memory Lane and the Library (uses the first songs' artwork).
export const MemoryCover = ({ tracks }) => <Cover tracks={tracks} icon="clock" />;

// A time capsule whose day has come (also what a reminder notification leads to).
export function CapsuleReady() {
  const ready = useStore(capsules, (c) => c.items.find((x) => !x.openedAt && x.opensAt <= Date.now()) || null);
  if (!ready) return null;
  return (
    <a className="continue-card" href={'#/capsule/' + ready.id}>
      <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#f08c00,#ad3ef0)' }}>
        <Icon name="clock" size={22} />
      </span>
      <span className="continue-text">
        <b>Your time capsule is ready</b>
        <small>“{ready.title}” · sealed {new Date(ready.created).toLocaleDateString()}</small>
      </span>
      <Icon name="chevron-right" size={18} />
    </a>
  );
}
