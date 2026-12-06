// Home's front row: your streak, minutes and leaderboard rank (tap for Stats
// and the Leaderboard), the newest feature you haven't seen, and on the
// website, an offer to turn on reminders.
import '../engage.css';
import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { profile } from '../state/profile.js';
import { makeStats } from '../state/stats.js';
import { freshNews, loadNews, markNewsSeen, news, reminders, webReminders } from '../state/engage.js';
import { allowWebNotifications, webNotifySupported } from '../state/updates.js';

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');

// This week's rank, kept for 10 minutes so Home doesn't ask the cloud every visit.
let rankMemo = null;
function useWeekRank(viewer) {
  const [rank, setRank] = useState(() => (rankMemo && rankMemo.viewer === viewer && Date.now() - rankMemo.t < 600000 ? rankMemo.v : null));
  useEffect(() => {
    if (!viewer || rank) return;
    let alive = true;
    api
      .board('week')
      .then((d) => {
        const me = d?.me;
        if (!me) return;
        // How far behind the next place up (when it's on the shown list).
        const above = me.rank > 1 ? d.top?.find((r) => r.rank === me.rank - 1) : null;
        const v = { rank: me.rank || null, minutes: me.minutes || 0, gap: above ? Math.max(1, above.minutes - me.minutes + 1) : null, total: d.total || 0 };
        rankMemo = { viewer, t: Date.now(), v };
        if (alive) setRank(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [viewer, rank]);
  return rank;
}

export function YourWeek() {
  const viewer = useStore(profile, (p) => (p.account ? p.id : null));
  const stats = useMemo(() => {
    try {
      return makeStats();
    } catch {
      return null;
    }
  }, []);
  const rank = useWeekRank(viewer);
  if (!stats) return null;
  const { streak, weekMinutes } = stats;
  const rankLine = !viewer
    ? 'Sign in to compete'
    : !rank
      ? 'This week’s leaderboard'
      : rank.rank === 1
        ? 'You’re on top this week 👑'
        : rank.rank && rank.gap
          ? `${fmt(rank.gap)} min to pass #${rank.rank - 1}`
          : rank.rank
            ? `of ${fmt(rank.total)} listeners`
            : 'Listen to get on the board';
  const nudge =
    streak.current > 0 && !streak.playedToday
      ? `Play a song today to keep your ${streak.current}-day streak going 🔥`
      : streak.current === 0
        ? 'Play a song today to start a streak'
        : null;
  return (
    <section className="engage" aria-label="Your week">
      <div className="engage-row">
        <a className="engage-stat" href="#/stats">
          <span className="engage-icon engage-icon--flame">
            <Icon name="flame" size={20} />
          </span>
          <b>{fmt(streak.current)}</b>
          <small>day streak</small>
        </a>
        <a className="engage-stat" href="#/stats">
          <span className="engage-icon engage-icon--clock">
            <Icon name="clock" size={20} />
          </span>
          <b>{fmt(weekMinutes)}</b>
          <small>min this week</small>
        </a>
        <a className="engage-stat engage-stat--rank" href="#/leaderboard">
          <span className="engage-icon engage-icon--trophy">
            <Icon name="trophy" size={20} />
          </span>
          <b>{rank?.rank ? '#' + fmt(rank.rank) : '—'}</b>
          <small>{rankLine}</small>
        </a>
      </div>
      {nudge && <p className="engage-nudge">{nudge}</p>}
    </section>
  );
}

// "New in Neevora": the newest feature this listener hasn't seen.
export function NewsCard() {
  const item = useStore(news, () => freshNews());
  useEffect(() => {
    loadNews();
  }, []);
  if (!item) return null;
  return (
    <section className="news-card" aria-label="New in Neevora">
      <span className="news-icon">
        <Icon name="star" size={20} />
      </span>
      <div className="news-text">
        <small>New in Neevora</small>
        <b>{item.title}</b>
        {item.text && <span>{item.text}</span>}
      </div>
      <div className="news-actions">
        <a
          className="btn btn--accent"
          href={item.href}
          onClick={() => markNewsSeen(item.id)}
        >
          Show me
        </a>
        <button className="icon-btn" aria-label="Dismiss" onClick={() => markNewsSeen(item.id)}>
          <Icon name="close" size={18} />
        </button>
      </div>
    </section>
  );
}

// Website: offer reminders (the browser asks once, after a tap).
const ASKED = 'neevora.remind-asked';
export function RemindPrompt() {
  const on = useStore(reminders, (s) => s.on);
  const [hidden, setHidden] = useState(() => {
    try {
      return Boolean(localStorage.getItem(ASKED));
    } catch {
      return true;
    }
  });
  if (!webNotifySupported || !on || hidden || Notification.permission !== 'default') return null;
  const close = () => {
    try {
      localStorage.setItem(ASKED, '1');
    } catch {
      /* private mode */
    }
    setHidden(true);
  };
  return (
    <section className="remind-prompt">
      <Icon name="bell" size={20} />
      <span>Get a nudge when your Wrapped is ready and when new features arrive.</span>
      <button
        className="btn"
        onClick={async () => {
          const r = await allowWebNotifications();
          close();
          if (r === 'granted') webReminders();
        }}
      >
        Turn on
      </button>
      <button className="icon-btn" aria-label="Not now" onClick={close}>
        <Icon name="close" size={18} />
      </button>
    </section>
  );
}
