// Guess the song: 10 rounds. A few seconds of a song play (its 30-second
// preview clip, in its own little player); pick the title from four. Faster
// right answers score more. Songs come from your own listening, or the charts.
import GlidePill from '../components/GlidePill.jsx';
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Spinner } from '../components/common.jsx';
import { api } from '../lib/api.js';
import { createStore, load, save, useStore } from '../lib/store.js';
import { canvasBlob, loadImage, shareImage } from '../lib/shareimage.js';
import { allSongs } from '../state/history.js';
import { library } from '../state/library.js';
import { player, playList, togglePlay } from '../state/player.js';
import { toast } from '../state/ui.js';
import { net, streamBlock } from '../state/network.js';
import { settings } from '../state/settings.js';
import { isHidden } from '../state/signals.js';
import '../game.css';

const ROUNDS = 10;
const CLIP_SECONDS = 12; // how long a clip plays
const ANSWER_SECONDS = 15; // time to answer
const MIN_POOL = 12;
const BEST_KEY = 'neevora.game';

const best = createStore(load(BEST_KEY, { mine: 0, hits: 0, played: 0 }));
best.subscribe(() => save(BEST_KEY, best.get()));

const MODES = [
  ['mine', 'My songs'],
  ['hits', 'Top hits'],
];

const shuffle = (a) => {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
// "Kesariya (From "Brahmastra")" → "Kesariya": the choices compare plain titles.
// (Brackets at the very start stay: "(I Can't Get No) Satisfaction".)
const plainTitle = (t) => String(t || '').replace(/(\S)\s*[([].*$/, '$1').trim().toLowerCase();
const firstArtist = (a) => String(a || '').split(/,|&| x | feat\.?/i)[0].trim().toLowerCase();

function uniqueSongs(list) {
  const seen = new Set();
  const out = [];
  for (const t of list) {
    if (!t?.preview || !t.title || t.vault) continue;
    // Like the player: no explicit songs when they're switched off, no hidden songs.
    if (t.explicit && settings.get().noExplicit) continue;
    if (isHidden(t)) continue;
    const k = plainTitle(t.title);
    if (!k || seen.has(k) || seen.has(t.id)) continue;
    seen.add(k);
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

async function chartSongs() {
  try {
    const c = await api.charts();
    return c?.songs || [];
  } catch {
    return [];
  }
}

// The songs a game can use (each with a preview clip).
async function makePool(mode) {
  if (mode === 'hits') return uniqueSongs(shuffle(await chartSongs()));
  const own = uniqueSongs([...allSongs().map((e) => e.t), ...library.get().liked]);
  if (own.length >= MIN_POOL) return shuffle(own);
  // Not much listening yet: topped up from the charts.
  return uniqueSongs([...shuffle(own), ...shuffle(await chartSongs())]);
}

// Three wrong titles for a song: other songs, best of the same genre, never the same title.
function choicesFor(song, pool) {
  const title = plainTitle(song.title);
  const others = shuffle(pool.filter((t) => plainTitle(t.title) !== title));
  others.sort((a, b) => (b.genre && b.genre === song.genre ? 1 : 0) - (a.genre && a.genre === song.genre ? 1 : 0));
  // Prefer different artists, so the artist name doesn't give it away.
  const diff = others.filter((t) => firstArtist(t.artist) !== firstArtist(song.artist));
  const wrong = [...diff, ...others.filter((t) => !diff.includes(t))].slice(0, 3);
  return shuffle([song, ...wrong]);
}

function useClip() {
  const audio = useRef(null);
  if (!audio.current && typeof Audio !== 'undefined') {
    audio.current = new Audio();
    audio.current.preload = 'auto';
  }
  useEffect(() => {
    const a = audio.current;
    return () => {
      a?.pause();
      if (a) {
        a.removeAttribute('src');
        a.load();
      }
    };
  }, []);
  return audio.current;
}

async function drawScore(canvas, score, right, of, modeLabel) {
  const W = 1080;
  canvas.width = canvas.height = W;
  const ctx = canvas.getContext('2d');
  await document.fonts?.ready;
  const FONT = "'Plus Jakarta Sans', system-ui, sans-serif";
  const g = ctx.createLinearGradient(0, 0, W, W);
  g.addColorStop(0, '#3a0a3a');
  g.addColorStop(0.55, '#14021f');
  g.addColorStop(1, '#2a0838');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, W);
  const rg = ctx.createRadialGradient(W * 0.8, W * 0.2, 0, W * 0.8, W * 0.2, W * 0.7);
  rg.addColorStop(0, 'rgba(255,79,191,0.45)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, W);
  const logo = await loadImage('/logo-mark.png');
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(244,220,241,0.85)';
  ctx.font = `700 44px ${FONT}`;
  ctx.fillText('GUESS THE SONG', W / 2, 250);
  ctx.fillStyle = '#fff';
  ctx.font = `800 260px ${FONT}`;
  ctx.fillText(String(score), W / 2, 540);
  ctx.font = `600 52px ${FONT}`;
  ctx.fillText(`${right} of ${of} right · ${modeLabel}`, W / 2, 650);
  ctx.fillStyle = 'rgba(244,220,241,0.75)';
  ctx.font = `500 40px ${FONT}`;
  ctx.fillText('Can you beat me? Play it on Neevora', W / 2, 760);
  if (logo) ctx.drawImage(logo, W / 2 - 60, 860, 120, 120);
}

export default function Game() {
  const [mode, setMode] = useState('mine');
  const [stage, setStage] = useState('start'); // start | loading | play | done
  const [rounds, setRounds] = useState([]); // { song, choices, picked, points, ms, failed }
  const [n, setN] = useState(0);
  const [left, setLeft] = useState(ANSWER_SECONDS);
  const [waiting, setWaiting] = useState(true); // the clip is loading
  const [paused, setPaused] = useState(null); // null | 'away' | 'music' | 'tap' (the clip needs a tap to play)
  const [tries, setTries] = useState(0); // a clip that failed is swapped for a spare song
  const [newBest, setNewBest] = useState(false);
  const started = useRef(0);
  const elapsed = useRef(0); // seconds of this round already gone (when paused)
  const spares = useRef([]);
  const pool = useRef([]);
  const clip = useClip();
  const bestScores = useStore(best);
  const canvas = useRef(null);

  const round = rounds[n];
  const answered = round?.picked != null;
  const score = rounds.reduce((s, r) => s + (r.points || 0), 0);
  const right = rounds.filter((r) => r.points > 0).length;
  const played = rounds.filter((r) => !r.failed).length;

  // Pauses the listener's own music (also when it's still loading).
  const quietMain = () => {
    if (player.get().playing) togglePlay();
  };
  // Music that's still starting: wait for it (up to 4 s), then pause it.
  const settleMain = () =>
    new Promise((done) => {
      if (!player.get().loading) return done();
      const off = player.subscribe(() => {
        const s = player.get();
        if (!s.loading || s.playing) finish();
      });
      const t = setTimeout(finish, 4000);
      function finish() {
        off();
        clearTimeout(t);
        done();
      }
    }).then(quietMain);
  const pausedRef = useRef(null);
  pausedRef.current = paused;

  async function start() {
    if (!net.get().online) return toast("You're offline. Guess the song needs the internet for its clips.");
    const blocked = streamBlock();
    if (blocked) return toast(blocked);
    setStage('loading');
    quietMain(); // the game's clips play on their own
    const all = await makePool(mode);
    if (all.length < 4) {
      setStage('start');
      toast(mode === 'mine' ? 'Play a few more songs first, or try Top hits' : "Couldn't load the charts. Check your connection.");
      return;
    }
    await settleMain();
    pool.current = all;
    spares.current = all.slice(ROUNDS);
    setRounds(all.slice(0, ROUNDS).map((song) => ({ song, choices: choicesFor(song, all), picked: null, points: 0 })));
    setN(0);
    setTries(0);
    setPaused(null);
    setNewBest(false);
    setWaiting(true);
    setLeft(ANSWER_SECONDS);
    setStage('play');
  }

  // A clip that won't play: another song takes its place, or the round is left out.
  function clipFailed() {
    const spare = spares.current.shift();
    if (spare) {
      setRounds((rs) => rs.map((r, i) => (i === n ? { song: spare, choices: choicesFor(spare, pool.current), picked: null, points: 0 } : r)));
      setTries((t) => t + 1);
    } else {
      setRounds((rs) => rs.map((r, i) => (i === n ? { ...r, picked: -2, points: 0, failed: true } : r)));
      setWaiting(false);
    }
  }

  // Each round: load the clip, play it from a few seconds in; the countdown
  // starts when sound actually starts.
  useEffect(() => {
    if (stage !== 'play' || !round || !clip || answered) return;
    let alive = true;
    let fired = false;
    setWaiting(true);
    setLeft(ANSWER_SECONDS);
    elapsed.current = 0;
    const onPlaying = () => {
      if (!alive) return;
      clip.removeEventListener('playing', onPlaying);
      clearTimeout(slow);
      started.current = performance.now();
      setWaiting(false);
    };
    const fail = () => {
      if (!alive || fired) return;
      fired = true;
      clearTimeout(slow);
      clipFailed();
    };
    const go = () => {
      if (!alive || fired) return;
      fired = true;
      clip.removeEventListener('canplay', go);
      try {
        clip.currentTime = Math.min(6, (clip.duration || 30) / 4);
      } catch {
        /* not seekable: from the start */
      }
      clip.play().catch((e) => {
        if (!alive) return;
        // The browser wants a tap before sound: show a play button.
        if (e?.name === 'NotAllowedError') {
          clearTimeout(slow);
          setPaused('tap');
        } else if (e?.name !== 'AbortError') fail(); // AbortError: paused on purpose
      });
    };
    clip.addEventListener('canplay', go);
    clip.addEventListener('playing', onPlaying);
    clip.addEventListener('error', () => ((fired = false), fail()), { once: true });
    clip.src = round.song.preview;
    clip.load();
    // No sound after 10 s: another song instead.
    const slow = setTimeout(() => {
      if (pausedRef.current) return; // paused while loading: it plays on Carry on
      fired = false;
      fail();
    }, 10000);
    return () => {
      alive = false;
      clearTimeout(slow);
      clip.removeEventListener('canplay', go);
      clip.removeEventListener('playing', onPlaying);
      clip.pause();
    };
  }, [stage, n, tries]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pause the round when the app goes to the background, or the listener's
  // own music starts (the mini player, headphones…): no two songs at once.
  useEffect(() => {
    if (stage !== 'play') return;
    const hold = (why) => {
      if (answered) return clip?.pause();
      setPaused((p) => {
        if (p) return p;
        if (!waiting) elapsed.current = (performance.now() - started.current) / 1000;
        clip?.pause();
        return why;
      });
    };
    const vis = () => document.hidden && hold('away');
    document.addEventListener('visibilitychange', vis);
    const off = player.subscribe(() => player.get().playing && hold('music'));
    return () => {
      document.removeEventListener('visibilitychange', vis);
      off();
    };
  }, [stage, answered, waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  function resume() {
    quietMain();
    const was = paused;
    setPaused(null);
    if (was === 'tap' || waiting) {
      clip?.play().catch(() => setPaused('tap'));
      return;
    }
    started.current = performance.now() - elapsed.current * 1000;
    if (elapsed.current < CLIP_SECONDS) clip?.play().catch(() => {});
  }

  useEffect(() => {
    if (stage !== 'play' || waiting || answered || paused) return;
    const id = setInterval(() => {
      const gone = (performance.now() - started.current) / 1000;
      if (gone >= CLIP_SECONDS) clip?.pause();
      const l = Math.max(0, ANSWER_SECONDS - gone);
      setLeft(l);
      if (l <= 0) answer(-1);
    }, 100);
    return () => clearInterval(id);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  function answer(k) {
    if (answered || waiting || paused) return;
    const ms = performance.now() - started.current;
    const ok = k >= 0 && round.choices[k] === round.song;
    // 50 for a right answer, up to 100 more for speed.
    const points = ok ? Math.round(50 + 100 * Math.max(0, 1 - ms / 1000 / ANSWER_SECONDS)) : 0;
    setRounds((rs) => rs.map((r, i) => (i === n ? { ...r, picked: k, points, ms } : r)));
    navigator.vibrate?.(ok ? 20 : [30, 40, 30]);
  }

  function nextRound() {
    clip?.pause();
    if (n + 1 < rounds.length) {
      // The next round's choices stay locked until its clip plays.
      setWaiting(true);
      setLeft(ANSWER_SECONDS);
      setPaused(null);
      return setN(n + 1);
    }
    const b = best.get();
    // Only full games count for the best score.
    const full = played >= ROUNDS;
    setNewBest(full && score > 0 && score > (b[mode] || 0));
    best.set({ ...(full ? { [mode]: Math.max(b[mode] || 0, score) } : {}), played: (b.played || 0) + 1 });
    setStage('done');
  }

  async function share() {
    try {
      const c = canvas.current || document.createElement('canvas');
      await drawScore(c, score, right, played, MODES.find((m) => m[0] === mode)[1]);
      await shareImage(await canvasBlob(c), { name: 'neevora-guess-the-song', text: `I scored ${score} in Guess the song on Neevora (${right}/${played}). Can you beat it?`, title: 'Share your score' });
    } catch {
      toast("Couldn't share the score");
    }
  }

  if (stage === 'start' || stage === 'loading') {
    return (
      <div className="page n2 game-page">
        <h1 className="page-title">Guess the song</h1>
        <p className="muted page-lead">A few seconds of a song play. Pick its name from four. The faster you get it right, the more points.</p>
        <div className="segmented game-modes" role="radiogroup" aria-label="Songs">
          <GlidePill />
          {MODES.map(([id, label]) => (
            <button key={id} role="radio" aria-checked={mode === id} className={mode === id ? 'on' : ''} onClick={() => setMode(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="game-hero">
          <span className="game-hero-icon">
            <Icon name="music" size={40} />
          </span>
          <p>
            {mode === 'mine' ? 'Songs from your own listening and liked songs.' : 'The most played songs right now.'} {ROUNDS} rounds.
          </p>
          {bestScores[mode] > 0 && (
            <p className="game-best">
              <Icon name="star-fill" size={14} /> Your best: <b>{bestScores[mode]}</b>
            </p>
          )}
          <button className="btn btn--accent game-start" onClick={start} disabled={stage === 'loading'}>
            {stage === 'loading' ? <Spinner size={18} /> : <Icon name="play" size={18} />} {stage === 'loading' ? 'Getting songs…' : 'Start'}
          </button>
        </div>
      </div>
    );
  }

  if (stage === 'done') {
    return (
      <div className="page n2 game-page">
        <h1 className="page-title">Guess the song</h1>
        <div className="game-result">
          <span className="game-result-label">{newBest ? 'New best score!' : 'Your score'}</span>
          <span className="game-result-big">{score}</span>
          <span className="muted">
            {right} of {played} right{bestScores[mode] ? ` · best ${bestScores[mode]}` : ''}
          </span>
          <div className="game-result-actions">
            <button className="btn btn--accent" onClick={() => setStage('start')}>
              <Icon name="refresh" size={18} /> Play again
            </button>
            <button className="btn" onClick={share}>
              <Icon name="link" size={18} /> Share score
            </button>
          </div>
        </div>
        <section className="section">
          <div className="section-head">
            <h2>The songs</h2>
            <button className="chip" onClick={() => playList(rounds.map((r) => r.song), 0, 'game')}>
              <Icon name="play" size={14} /> Play them all
            </button>
          </div>
          <ol className="game-reveal">
            {rounds.map((r, i) => (
              <li key={r.song.id} className={r.points ? 'ok' : 'miss'}>
                {r.song.artwork ? <img src={r.song.artwork} alt="" /> : <span className="game-noart" />}
                <span>
                  <strong>{r.song.title}</strong>
                  <small>
                    {r.song.artist} · {r.failed ? "clip didn't play" : r.points ? `+${r.points}` : 'missed'}
                  </small>
                </span>
                <button className="icon-btn" aria-label={`Play ${r.song.title}`} onClick={() => playList(rounds.map((x) => x.song), i, 'game')}>
                  <Icon name="play" size={18} />
                </button>
              </li>
            ))}
          </ol>
        </section>
        <canvas ref={canvas} hidden />
      </div>
    );
  }

  // Playing a round.
  const pct = (left / ANSWER_SECONDS) * 100;
  const ask = round.failed
    ? "Couldn't play this clip"
    : paused === 'tap'
      ? 'Tap play to hear the clip'
      : paused
        ? 'Paused'
        : waiting
          ? 'Loading the clip…'
          : answered
            ? round.points
              ? `Right! +${round.points}`
              : round.picked < 0
                ? "Time's up"
                : 'Not this time'
            : 'What song is this?';
  return (
    <div className="page n2 game-page">
      <div className="game-bar">
        <span>
          Round <b>{n + 1}</b> of {rounds.length}
        </span>
        <span>
          <b>{score}</b> points
        </span>
      </div>
      <div className={'game-disc' + (waiting || paused ? ' is-waiting' : answered ? ' is-done' : ' is-on')} aria-hidden="true">
        {answered && round.song.artwork ? <img src={round.song.artwork} alt="" /> : <Icon name={waiting && !paused ? 'clock' : 'music'} size={46} />}
      </div>
      <div className="game-timer" role="timer" aria-label={`${Math.ceil(left)} seconds left`}>
        <span style={{ width: pct + '%' }} />
      </div>
      <p className="game-ask">{ask}</p>
      {paused && !answered && (
        <button className="btn btn--accent game-resume" onClick={resume}>
          <Icon name="play" size={18} /> {paused === 'tap' ? 'Play the clip' : paused === 'music' ? 'Back to the game (pauses your music)' : 'Carry on'}
        </button>
      )}
      <div className="game-choices">
        {round.choices.map((c, k) => {
          const state = !answered ? '' : c === round.song ? ' is-right' : k === round.picked ? ' is-wrong' : ' is-dim';
          return (
            <button key={c.id} className={'game-choice' + state} disabled={waiting || answered || !!paused} onClick={() => answer(k)}>
              <b>{c.title.replace(/\s*\((From|feat)[^)]*\)/i, '')}</b>
              <small>{c.artist}</small>
            </button>
          );
        })}
      </div>
      {/* Always takes its space, so a second tap can't land on "Stop the game". */}
      <button className={'btn btn--accent game-next' + (answered ? '' : ' is-hidden')} onClick={nextRound} disabled={!answered} aria-hidden={!answered}>
        {n + 1 < rounds.length ? 'Next song' : 'See your score'} <Icon name="chevron-right" size={18} />
      </button>
      <button
        className="link-btn game-quit"
        onClick={() => {
          clip?.pause();
          setStage('start');
        }}
      >
        Stop the game
      </button>
    </div>
  );
}
