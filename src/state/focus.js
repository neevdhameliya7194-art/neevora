// Study & Focus mode: a Pomodoro timer (focus, short break, and a long break
// after every few rounds) with focus music that keeps playing with the screen
// off (free songs from Audius, in Android's own player).
// Times are kept as clock times, not counted ticks, so the timer stays right
// even when the phone is locked or the app is in the background.
import { createStore, load, save } from '../lib/store.js';
import { NativeAudio } from '../lib/nativeAudio.js';
import { player, playList, togglePlay } from './player.js';
import { focusMusic } from './recommend.js';
import { toast } from './ui.js';

const KEY = 'neevora.focus';
const MIN = 60 * 1000;
const today = () => new Date().toDateString();

export const PLANS = {
  classic: { name: '25 / 5', work: 25, short: 5, long: 15, every: 4 },
  long: { name: '50 / 10', work: 50, short: 10, long: 20, every: 3 },
  short: { name: '15 / 3', work: 15, short: 3, long: 10, every: 4 },
};

const saved = load(KEY, {});
// phase: 'idle' | 'work' | 'break' | 'long';  endsAt: clock time;  left: ms when paused
export const focus = createStore({
  plan: saved.plan || 'classic',
  music: saved.music || 'lofi', // a FOCUS_KINDS key, 'mine' (keep what's playing) or 'none'
  pauseOnBreak: saved.pauseOnBreak ?? true,
  autoNext: saved.autoNext ?? true,
  phase: saved.phase || 'idle',
  endsAt: saved.endsAt || 0,
  left: saved.left || 0,
  paused: saved.paused || false,
  round: saved.round || 1,
  day: saved.day === today() ? saved.day : today(),
  sessions: saved.day === today() ? saved.sessions || 0 : 0,
  minutes: saved.day === today() ? saved.minutes || 0 : 0,
  total: saved.total || 0, // all-time focus sessions
});
focus.subscribe(() => {
  const s = focus.get();
  save(KEY, { plan: s.plan, music: s.music, pauseOnBreak: s.pauseOnBreak, autoNext: s.autoNext, phase: s.phase, endsAt: s.endsAt, left: s.left, paused: s.paused, round: s.round, day: s.day, sessions: s.sessions, minutes: s.minutes, total: s.total });
});

const plan = () => PLANS[focus.get().plan] || PLANS.classic;
export const remaining = () => {
  const s = focus.get();
  if (s.phase === 'idle') return plan().work * MIN;
  return s.paused ? s.left : Math.max(0, s.endsAt - Date.now());
};
export const phaseLength = () => {
  const s = focus.get();
  const p = plan();
  return (s.phase === 'break' ? p.short : s.phase === 'long' ? p.long : p.work) * MIN;
};

let musicPaused = false; // the break paused the music; the next focus round resumes it

async function startMusic() {
  const { music } = focus.get();
  if (music === 'none' || music === 'mine') return;
  try {
    const tracks = await focusMusic(music);
    if (tracks.length) playList(tracks, 0, 'focus:' + music);
  } catch {
    toast("Couldn't load focus music. The timer is still running.");
  }
}

export function startFocus() {
  const p = plan();
  focus.set({ phase: 'work', endsAt: Date.now() + p.work * MIN, paused: false, left: 0, round: 1 });
  musicPaused = false;
  startMusic();
  toast(`Focus for ${p.work} minutes. You've got this.`);
}

export function pauseFocus() {
  const s = focus.get();
  if (s.phase === 'idle' || s.paused) return;
  focus.set({ paused: true, left: Math.max(0, s.endsAt - Date.now()) });
}
export function resumeFocus() {
  const s = focus.get();
  if (!s.paused) return;
  focus.set({ paused: false, endsAt: Date.now() + s.left, left: 0 });
}
export function stopFocus() {
  focus.set({ phase: 'idle', endsAt: 0, left: 0, paused: false, round: 1 });
}
// Jump to the end of this part (counts a focus round only if it's nearly done).
export const skipPhase = () => finishPhase(true);

function chime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    [880, 660, 990].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      const t = ctx.currentTime + i * 0.22;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch {
    /* no sound available */
  }
}

function tell(title, text) {
  chime();
  toast(`${title} ${text}`);
  // A notification too, for when the phone is locked or Neevora is in the background.
  if (NativeAudio && document.visibilityState !== 'visible') NativeAudio.showNotice({ title, text }).catch(() => {});
}

function finishPhase(skipped = false) {
  const s = focus.get();
  if (s.phase === 'idle') return;
  const p = plan();
  const now = Date.now();
  if (s.phase === 'work') {
    const done = !skipped || remaining() < 2 * MIN;
    const long = s.round % p.every === 0;
    const mins = done ? p.work : Math.round((p.work * MIN - remaining()) / MIN);
    focus.set({
      phase: long ? 'long' : 'break',
      endsAt: now + (long ? p.long : p.short) * MIN,
      paused: !s.autoNext,
      left: (long ? p.long : p.short) * MIN,
      sessions: s.sessions + (done ? 1 : 0),
      total: s.total + (done ? 1 : 0),
      minutes: s.minutes + Math.max(0, mins),
    });
    if (s.pauseOnBreak && player.get().playing) {
      togglePlay();
      musicPaused = true;
    }
    tell(long ? 'Long break!' : 'Time for a break.', `${long ? p.long : p.short} minutes. Stretch, drink some water.`);
  } else {
    focus.set({ phase: 'work', round: s.round + 1, endsAt: now + p.work * MIN, paused: !s.autoNext, left: p.work * MIN });
    if (musicPaused && !player.get().playing && player.get().index >= 0) togglePlay();
    musicPaused = false;
    tell('Break over.', `Focus round ${s.round + 1}: ${p.work} minutes.`);
  }
}

// Check the clock every second, and whenever the player reports (it keeps
// reporting while music plays with the screen off).
function check() {
  const s = focus.get();
  if (s.day !== today()) focus.set({ day: today(), sessions: 0, minutes: 0 });
  if (s.phase !== 'idle' && !s.paused && Date.now() >= s.endsAt) finishPhase();
}
setInterval(check, 1000);
player.subscribe(check);
document.addEventListener('visibilitychange', check);
