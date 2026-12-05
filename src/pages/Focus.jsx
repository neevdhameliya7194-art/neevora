import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Segmented } from '../components/MoreSettings.jsx';
import { useStore } from '../lib/store.js';
import { FOCUS_KINDS } from '../state/recommend.js';
import { PLANS, focus, pauseFocus, phaseLength, remaining, resumeFocus, skipPhase, startFocus, stopFocus } from '../state/focus.js';
import { IS_NATIVE } from '../lib/server.js';

const LABEL = { idle: 'Ready to focus', work: 'Focus', break: 'Short break', long: 'Long break' };
const clock = (msLeft) => {
  const s = Math.ceil(msLeft / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function Focus() {
  const f = useStore(focus);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, []);
  const left = remaining();
  const total = phaseLength();
  const progress = f.phase === 'idle' ? 0 : 1 - left / total;
  const plan = PLANS[f.plan] || PLANS.classic;
  const R = 108;
  const C = 2 * Math.PI * R;

  return (
    <div className="page focus-page">
      <h1 className="page-title">Study &amp; Focus</h1>
      <p className="muted">Work in focused rounds with short breaks (the Pomodoro method). Neevora pauses the music for breaks and tells you when to start again.</p>

      <div className={'focus-ring is-' + f.phase + (f.paused ? ' is-paused' : '')}>
        <svg viewBox="0 0 240 240" aria-hidden="true">
          <circle cx="120" cy="120" r={R} className="focus-track" />
          <circle cx="120" cy="120" r={R} className="focus-progress" strokeDasharray={C} strokeDashoffset={C * (1 - progress)} transform="rotate(-90 120 120)" />
        </svg>
        <div className="focus-center" role="timer" aria-live="off">
          <span className="focus-phase">{LABEL[f.phase]}</span>
          <b className="focus-time">{clock(left)}</b>
          <span className="focus-round">
            {f.phase === 'idle' ? `${plan.work} min focus · ${plan.short} min break` : `Round ${f.round}${f.paused ? ' · paused' : ''}`}
          </span>
        </div>
      </div>

      <div className="focus-actions">
        {f.phase === 'idle' ? (
          <button className="btn btn--accent btn--big" onClick={startFocus}>
            <Icon name="play" size={18} /> Start focusing
          </button>
        ) : (
          <>
            {f.paused ? (
              <button className="btn btn--accent btn--big" onClick={resumeFocus}>
                <Icon name="play" size={18} /> {f.endsAt && f.left === phaseLength() ? 'Start' : 'Resume'}
              </button>
            ) : (
              <button className="btn btn--big" onClick={pauseFocus}>
                <Icon name="pause" size={18} /> Pause
              </button>
            )}
            <button className="btn" onClick={skipPhase}>
              <Icon name="next" size={16} /> {f.phase === 'work' ? 'Take a break' : 'Skip break'}
            </button>
            <button className="btn" onClick={stopFocus}>
              <Icon name="close" size={16} /> Stop
            </button>
          </>
        )}
      </div>

      <div className="focus-stats">
        <div>
          <b>{f.sessions}</b>
          <span>rounds today</span>
        </div>
        <div>
          <b>{f.minutes}</b>
          <span>minutes focused today</span>
        </div>
        <div>
          <b>{f.total}</b>
          <span>rounds in all</span>
        </div>
      </div>

      <section className="panel">
        <h2>Timer</h2>
        <Segmented label="Focus and break length" value={f.plan} onChange={(v) => focus.set({ plan: v })} options={Object.entries(PLANS).map(([k, p]) => [k, p.name])} />
        <p className="muted small">
          {plan.work} minutes of focus, {plan.short}-minute breaks, and a {plan.long}-minute break after every {plan.every} rounds.
        </p>
        <label className="focus-check">
          <input type="checkbox" checked={f.pauseOnBreak} onChange={(e) => focus.set({ pauseOnBreak: e.target.checked })} /> Pause the music during breaks
        </label>
        <label className="focus-check">
          <input type="checkbox" checked={f.autoNext} onChange={(e) => focus.set({ autoNext: e.target.checked })} /> Start the next round and break by themselves
        </label>
      </section>

      <section className="panel">
        <h2>Focus music</h2>
        <div className="chips" role="radiogroup" aria-label="Focus music">
          {[...Object.entries(FOCUS_KINDS).map(([k, v]) => [k, v.name]), ['mine', 'Keep my music'], ['none', 'No music']].map(([k, name]) => (
            <button key={k} type="button" role="radio" aria-checked={f.music === k} className={'chip' + (f.music === k ? ' on' : '')} onClick={() => focus.set({ music: k })}>
              {name}
            </button>
          ))}
        </div>
        <p className="muted small">
          Focus music is free, full-length music from artists on Audius{IS_NATIVE ? ', so it keeps playing with the screen off' : ''}. It starts when you press Start.
        </p>
      </section>
    </div>
  );
}
