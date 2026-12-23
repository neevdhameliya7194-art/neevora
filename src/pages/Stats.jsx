// Stats & streaks (from this device's own listening) and the Neevora
// leaderboard (everyone's minutes, from the Neevora cloud).
import GlidePill from '../components/GlidePill.jsx';
import { useEffect, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Empty, ErrorState, Spinner } from '../components/common.jsx';
import { api } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { redirect } from '../lib/router.js';
import { HAS_CLOUD } from '../lib/server.js';
import { history } from '../state/history.js';
import { playList } from '../state/player.js';
import { profile } from '../state/profile.js';
import { makeStats } from '../state/stats.js';
import { toast } from '../state/ui.js';
import '../stats.css';

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
const PERIODS = [
  ['week', 'Last 7 days'],
  ['month', 'Last 30 days'],
  ['year', 'This year'],
  ['all', 'All time'],
];

function MyStats() {
  const songs = useStore(history, (h) => h.songs);
  const s = useMemo(() => makeStats(), [songs]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s.total) {
    return (
      <Empty icon="chart" title="No stats yet">
        Play some music: your streaks, minutes and badges fill in by themselves.
      </Empty>
    );
  }
  const max = Math.max(1, ...s.week.map((w) => w.minutes));
  const earned = s.badges.filter((b) => b.earned).length;
  return (
    <>
      <div className="stats-tiles">
        <div className={'stats-tile stats-tile--streak' + (s.streak.current ? ' on' : '')}>
          <span className="stats-flame" aria-hidden="true">🔥</span>
          <b>{s.streak.current}</b>
          <small>day streak{s.streak.current && !s.streak.playedToday ? ' · play today to keep it' : ''}</small>
        </div>
        <div className="stats-tile">
          <b>{s.streak.best}</b>
          <small>best streak</small>
        </div>
        <div className="stats-tile">
          <b>{fmt(s.today)}</b>
          <small>minutes today</small>
        </div>
        <div className="stats-tile">
          <b>{fmt(s.weekMinutes)}</b>
          <small>minutes this week</small>
        </div>
      </div>

      <section className="section">
        <div className="section-head">
          <h2>Last 7 days</h2>
        </div>
        <div className="stats-bars" role="img" aria-label={s.week.map((w) => `${w.label}: ${w.minutes} minutes`).join(', ')}>
          {s.week.map((w, i) => (
            <div key={w.from} className={'stats-bar' + (i === 6 ? ' today' : '')}>
              <span className="stats-bar-n">{w.minutes || ''}</span>
              <span className="stats-bar-fill" style={{ '--h': Math.max(3, (w.minutes / max) * 100) + '%' }} />
              <span className="stats-bar-d">{w.label}</span>
            </div>
          ))}
        </div>
      </section>

      {s.topSongs.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Your week's top songs</h2>
            <button className="chip" onClick={() => playList(s.topSongs.map((x) => x.track), 0, 'stats:week')}>
              <Icon name="play" size={14} /> Play
            </button>
          </div>
          <ol className="recap-rows">
            {s.topSongs.map((x, k) => (
              <li key={x.track.id}>
                <b>{k + 1}</b>
                {x.track.artwork ? <img src={x.track.artwork} alt="" /> : <span className="recap-noart" />}
                <span>
                  <strong>{x.track.title}</strong>
                  <small>
                    {x.track.artist} · {x.plays} play{x.plays === 1 ? '' : 's'}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {s.topArtists.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Your week's top artists</h2>
          </div>
          <div className="chips">
            {s.topArtists.map((a) => (
              <button key={a.artist} className="chip" onClick={() => playList(a.tracks, 0, 'stats-artist:' + a.artist)}>
                <Icon name="play" size={14} /> {a.artist} · {a.plays}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2>Badges</h2>
          <span className="muted small">
            {earned} of {s.badges.length}
          </span>
        </div>
        <div className="stats-badges">
          {s.badges.map((b) => (
            <div key={b.id} className={'stats-badge' + (b.earned ? ' earned' : '')} title={b.about}>
              <span className="stats-badge-icon">
                <Icon name={b.icon} size={22} />
              </span>
              <b>{b.name}</b>
              <small>{b.about}</small>
              {!b.earned && (
                <span className="stats-progress" aria-label={`${b.have} of ${b.need}`}>
                  <span style={{ width: (b.have / b.need) * 100 + '%' }} />
                </span>
              )}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function Leaderboard() {
  if (!HAS_CLOUD) {
    return (
      <Empty icon="users" title="The leaderboard is in the Neevora app">
        Open Neevora on your phone or at the Neevora website to see who listens most.
      </Empty>
    );
  }
  return <LiveLeaderboard />;
}

// The leaderboard is for Neevora profiles (the cloud only answers them).
function NeedProfile() {
  return (
    <Empty icon="users" title="Make a profile to see the leaderboard">
      Your profile is how Neevora counts your minutes. Only your first name is ever shown.
    </Empty>
  );
}

function LiveLeaderboard() {
  const me = useStore(profile);
  const [period, setPeriod] = useState('week');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!me.id) return;
    let alive = true;
    setError(null);
    setData(null);
    api
      .board(period)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message || 'Could not load the leaderboard'));
    return () => {
      alive = false;
    };
  }, [period, tick, me.id]);

  const setShown = async (show) => {
    setBusy(true);
    try {
      await api.boardShow(show);
      toast(show ? 'You’re on the leaderboard' : 'You’re hidden from the leaderboard');
      setTick((t) => t + 1);
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!me.id) return <NeedProfile />;
  return (
    <>
      <div className="segmented board-periods" role="radiogroup" aria-label="Period">
        <GlidePill />
        {PERIODS.map(([id, label]) => (
          <button key={id} role="radio" aria-checked={id === period} className={id === period ? 'on' : ''} onClick={() => setPeriod(id)}>
            {label}
          </button>
        ))}
      </div>
      {error && <ErrorState message={error} retry={() => setTick((t) => t + 1)} />}
      {!data && !error && (
        <div className="board-loading">
          <Spinner />
        </div>
      )}
      {data && (
        <>
          {data.me && (
            <div className="board-me">
              <div>
                <span className="muted small">You</span>
                <b>{data.me.rank ? `#${data.me.rank}` : data.me.minutes ? '—' : 'Not yet'}</b>
              </div>
              <div>
                <span className="muted small">Minutes</span>
                <b>{fmt(data.me.minutes)}</b>
              </div>
              <div>
                <span className="muted small">Ahead of</span>
                <b>{data.me.minutes && data.me.percentile != null ? data.me.percentile + '%' : '—'}</b>
              </div>
              <label className="board-toggle">
                <input type="checkbox" checked={data.me.shown} disabled={busy} onChange={(e) => setShown(e.target.checked)} />
                <span>Show me on the leaderboard</span>
              </label>
            </div>
          )}
          {data.top.length === 0 ? (
            <Empty icon="users" title="Nobody yet">
              The first to listen takes the top spot.
            </Empty>
          ) : (
            <ol className="board-list">
              {data.top.map((r) => (
                <li key={r.rank} className={(r.me ? 'me ' : '') + (r.rank <= 3 ? 'podium p' + r.rank : '')} style={{ '--k': Math.min(r.rank, 12) }}>
                  <span className="board-rank">{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</span>
                  <span className="board-name">
                    <b>
                      {r.name}
                      {r.me ? ' (you)' : ''}
                    </b>
                    <small>
                      {fmt(r.plays)} play{r.plays === 1 ? '' : 's'} · {fmt(r.songs)} song{r.songs === 1 ? '' : 's'}
                      {r.artist ? ` · loves ${r.artist}` : ''}
                    </small>
                  </span>
                  <span className="board-mins">
                    <b>{fmt(r.minutes)}</b>
                    <small>min</small>
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p className="muted small board-foot">
            {fmt(data.total)} listener{data.total === 1 ? '' : 's'} {period === 'all' ? 'so far' : 'in this period'}. Only first names are shown. Private listening never counts.
          </p>
        </>
      )}
    </>
  );
}

export default function Stats({ tab: initial = 'me' }) {
  const [tab, setTab] = useState(initial);
  useEffect(() => setTab(initial), [initial]);
  return (
    <div className="page n2 stats-page">
      <h1 className="page-title">{tab === 'board' ? 'Leaderboard' : 'Stats & streaks'}</h1>
      <div className="segmented stats-tabs" role="tablist">
        <GlidePill />
        {[
          ['me', 'My stats'],
          ['board', 'Leaderboard'],
        ].map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'on' : ''}
            onClick={() => {
              setTab(id);
              redirect(id === 'board' ? '/leaderboard' : '/stats');
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'board' ? <Leaderboard /> : <MyStats />}
      {tab === 'me' && (
        <a className="focus-tile stats-wrapped-link" href="#/recap?p=wrapped">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#ff4fbf,#8a3ffc)' }}>
            <Icon name="star" size={22} />
          </span>
          <span>
            <b>Your Wrapped</b>
            <small>Your year in music, as a story to share</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
      )}
    </div>
  );
}
