// Your music recap: this month, last month or this year, from your own
// listening on this device. A story you tap through, with your own songs
// playing, a couple of guessing games, and a picture to share.
import GlidePill from '../components/GlidePill.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Empty } from '../components/common.jsx';
import { OnTop } from '../components/Modal.jsx';
import { useStore } from '../lib/store.js';
import { canvasBlob, loadImage, saveImage, shareImage } from '../lib/shareimage.js';
import { history } from '../state/history.js';
import { player, playList, togglePlay } from '../state/player.js';
import { makeRecap, markWrappedSeen, periods, personality } from '../state/recap.js';
import { useHash } from '../lib/router.js';
import { api } from '../lib/api.js';
import { settings } from '../state/settings.js';
import { toast } from '../state/ui.js';

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
// Songs from phone files or Community may have no artist or title.
const by = (t) => t?.artist || 'Unknown artist';
const name = (t) => String(t?.title || 'Unknown song');
const SLIDE_MS = 5200;
const day = (at) => new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' });
const hourName = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

// Each slide has its own colours (glow, glow, background).
const THEMES = [
  ['#ff4fbf', '#8a3ffc', '#12021b'],
  ['#ffd166', '#ff4f6d', '#1c0610'],
  ['#2ee6a6', '#3a7bfd', '#03141a'],
  ['#c084fc', '#f472b6', '#14061f'],
  ['#ff8a3d', '#ffd166', '#1c0b02'],
  ['#4fd1ff', '#a855f7', '#060b1f'],
  ['#f43f5e', '#fb7185', '#1a0309'],
];

// A playable sample of a song for the story's soundtrack: Apple's 30-second
// preview, or a free Audius song from a little way in. Nothing else is fetched.
function tuneOf(t) {
  if (/^https:\/\//.test(t?.preview || '')) return { id: t.id, src: t.preview };
  if (String(t?.id || '').startsWith('aud:') && /^https:\/\//.test(t.src || '')) return { id: t.id, src: t.src + '#t=45' };
  return null;
}

// The busiest hour, and the part of the day with the most music (they can differ).
const partOf = (h) => (h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 21 ? 'evening' : 'night');
function clockLine(peak, when) {
  const a = (w) => (w === 'afternoon' || w === 'evening' ? 'an' : 'a');
  if (!when || partOf(peak) === when) return `Your music peaks at ${hourName(peak)}${when ? `: you're ${a(when)} ${when} listener` : ''}.`;
  return `Your busiest hour is ${hourName(peak)}, but most of your music happens ${when === 'night' ? 'at night' : 'in the ' + when}.`;
}

const PERSONA_ICON = { owl: '🦉', sunrise: '🌅', loyal: '💞', explorer: '🧭', devotee: '🎤', daily: '📅', mixer: '🎛️' };

// Numbers rounded to look like a guess (1,234 -> 1,200).
const roundish = (n) => {
  const step = n >= 5000 ? 500 : n >= 1000 ? 100 : n >= 200 ? 50 : 10;
  return Math.max(step, Math.round(n / step) * step);
};
// Shuffled the same way every time for the same recap (no reshuffle on re-render).
function mix(arr, seed) {
  const out = [...arr];
  let x = Math.abs(Math.round(seed)) % 233280;
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 9301 + 49297) % 233280;
    const j = Math.floor((x / 233280) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// "That's like…": a feel for how much music the minutes are.
function compare(minutes) {
  if (minutes >= 2880) return `That's ${(minutes / 1440).toFixed(1)} whole days of music, nonstop.`;
  const hours = Math.round(minutes / 60);
  const films = Math.round(minutes / 150);
  if (films >= 2) return `That's ${fmt(hours)} hours: as long as ${fmt(films)} movies back to back.`;
  if (hours >= 1) return `That's ${fmt(hours)} hour${hours === 1 ? '' : 's'} of music.`;
  return 'Every minute counts.';
}

function slidesFor(r, p, rank) {
  const wrapped = Boolean(p.year);
  const who = wrapped ? personality(r) : null;
  const a = r.artists[0];
  const top = r.top[0];
  const months = r.months?.filter((m) => m.minutes > 0) || [];
  const monthTops = r.months?.filter((m) => m.top).map((m) => ({ art: m.top.track.artwork, title: m.top.track.title, sub: `${m.name} · ${by(m.top.track)}` })) || [];
  const tunes = r.topTracks.map(tuneOf).filter(Boolean);
  const artistTune = a ? a.tracks.map(tuneOf).find(Boolean) : null;
  const topTune = top ? tuneOf(top.track) : null;
  const peak = r.hours ? r.hours.indexOf(Math.max(...r.hours)) : -1;
  const stats = `${fmt(r.plays)} plays · ${fmt(r.songs)} songs · ${fmt(r.artistCount)} artists`;

  const list = [
    wrapped && { key: 'hello', kind: 'hello', eyebrow: 'Neevora Wrapped', big: p.title, unit: 'your year in music', sub: tunes.length ? 'Sound on 🔊  Tap to go on, hold to pause' : 'Tap to go on, hold to pause' },
    r.minutes >= 30
      ? {
          key: 'minutes',
          kind: 'guess',
          ms: 7000,
          eyebrow: `Your ${p.title} in music`,
          question: 'About how many minutes of music do you think you played?',
          // All rounded alike, so the real one doesn't stand out.
          options: mix([roundish(r.minutes * 0.5), roundish(r.minutes), roundish(r.minutes * 1.8)].map(fmt), r.minutes),
          answer: fmt(roundish(r.minutes)),
          reveal: { kind: 'count', to: r.minutes, unit: 'minutes of music', sub: compare(r.minutes), small: stats },
        }
      : { key: 'minutes', kind: 'big', count: r.minutes, eyebrow: `Your ${p.title} in music`, unit: 'minutes of music', sub: stats },
    r.first && { key: 'first', kind: 'cover', eyebrow: 'Where it all began', art: r.first.track.artwork, title: name(r.first.track), sub: `${by(r.first.track)} · your first song, on ${day(r.first.at)}`, music: tuneOf(r.first.track) },
    r.artists.length >= 3
      ? {
          key: 'artist',
          kind: 'guess',
          ms: 7000,
          eyebrow: 'Your artist',
          question: `Who did you play most in ${p.title}?`,
          options: mix(r.artists.slice(0, 3).map((x) => x.artist), r.plays),
          answer: a.artist,
          reveal: { kind: 'cover', round: true, art: a.art, title: a.artist, sub: `${fmt(a.plays)} plays · ${r.artistShare}% of everything you played` },
          music: artistTune,
        }
      : a && { key: 'artist', kind: 'cover', round: true, eyebrow: 'Your artist', art: a.art, title: a.artist, sub: `${fmt(a.plays)} plays`, music: artistTune },
    r.artists.length > 1 && { key: 'artists', kind: 'list', eyebrow: 'Your top artists', items: r.artists.map((x) => ({ art: x.art, title: x.artist, sub: `${fmt(x.plays)} plays`, round: true })), music: artistTune },
    r.top.length >= 3
      ? { key: 'songs', kind: 'countdown', ms: 8200, eyebrow: 'Your top songs', items: r.top.map((x) => ({ art: x.track.artwork, title: name(x.track), sub: `${by(x.track)} · ${fmt(x.plays)} plays` })), music: topTune }
      : top && { key: 'songs', kind: 'cover', eyebrow: 'Your song', art: top.track.artwork, title: name(top.track), sub: `${by(top.track)} · played ${top.plays} time${top.plays === 1 ? '' : 's'}`, music: topTune },
    r.repeat && { key: 'repeat', kind: 'cover', eyebrow: 'On repeat', art: r.repeat.track.artwork, title: name(r.repeat.track), sub: `You played it ${r.repeat.plays} times on ${day(r.repeat.at)}. No regrets.`, music: tuneOf(r.repeat.track) },
    r.bigDay && { key: 'bigday', kind: 'big', eyebrow: 'Your biggest day', big: day(r.bigDay.at), unit: `${fmt(r.bigDay.minutes)} minutes in one day`, sub: `${fmt(r.bigDay.plays)} songs. What a day.`, small: true },
    peak >= 0 && r.plays >= 10 && { key: 'clock', kind: 'clock', eyebrow: 'Your listening day', hours: r.hours, peak, sub: clockLine(peak, r.when) },
    r.genreShares.length >= 2 && { key: 'genres', kind: 'genres', eyebrow: 'Your sound', items: r.genreShares, sub: `Mostly ${r.genreShares[0].name}` },
    months.length > 1 && { key: 'months', kind: 'months', eyebrow: 'Your year, month by month', months: r.months, best: [...months].sort((x, y) => y.minutes - x.minutes)[0] },
    monthTops.length > 2 && { key: 'monthtops', kind: 'list', eyebrow: 'Each month’s song', items: monthTops.slice(-6), scroll: true },
    who && { key: 'who', kind: 'who', ms: 6500, eyebrow: 'Your listening personality', icon: PERSONA_ICON[who.id] || '🎧', big: who.name, sub: who.about },
    // Only with enough listeners for "top X%" to mean something, and only when it's good news.
    rank && rank.minutes > 0 && rank.total >= 5 && rank.topShare && rank.topShare <= 50 && {
      key: 'rank',
      kind: 'big',
      eyebrow: 'Compared with everyone on Neevora',
      big: `Top ${rank.topShare}%`,
      unit: 'of listeners',
      sub: rank.rank ? `#${rank.rank} on the ${p.title} leaderboard` : `You listened more than ${rank.percentile}% of Neevora listeners`,
    },
    {
      key: 'days',
      kind: 'big',
      eyebrow: 'You kept the music going',
      count: r.days,
      unit: `day${r.days === 1 ? '' : 's'} with music`,
      sub: [r.streak > 1 && `${r.streak} days in a row at best`, r.fresh > 0 && `${r.fresh} new song${r.fresh === 1 ? '' : 's'} discovered`].filter(Boolean).join(' · '),
    },
    { key: 'share', kind: 'share', eyebrow: 'Thanks for listening', title: `Your ${p.title} in music` },
  ].filter(Boolean);

  // The soundtrack: each slide plays its own song if it has one, otherwise
  // your top songs take turns, changing every few slides.
  return list.map((slide, k) => ({
    ...slide,
    theme: THEMES[k % THEMES.length],
    music: slide.music || (tunes.length ? tunes[Math.floor(k / 3) % tunes.length] : null),
  }));
}

// The summary picture (1080 × 1920, a story).
async function drawRecapCard(canvas, r, p) {
  const W = 1080;
  const H = 1920;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  await document.fonts?.ready;
  const FONT = "'Plus Jakarta Sans', system-ui, sans-serif";
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#2a0838');
  g.addColorStop(0.5, '#0d0115');
  g.addColorStop(1, '#3a0a3a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (const [x, y, c] of [
    [0.85, 0.12, 'rgba(255,79,191,0.4)'],
    [0.1, 0.55, 'rgba(138,63,252,0.42)'],
  ]) {
    const rg = ctx.createRadialGradient(W * x, H * y, 0, W * x, H * y, W * 0.8);
    rg.addColorStop(0, c);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }
  const [logo, ...arts] = await Promise.all([loadImage('/logo-mark.png'), ...r.top.slice(0, 5).map((s) => loadImage(s.track.artwork))]);
  const pad = 90;
  ctx.fillStyle = '#fff';
  ctx.font = `600 40px ${FONT}`;
  ctx.fillStyle = 'rgba(244,220,241,0.85)';
  ctx.fillText(p.year ? `MY NEEVORA WRAPPED ${p.title}` : `MY ${p.title.toUpperCase()} IN MUSIC`, pad, 230);
  ctx.fillStyle = '#fff';
  ctx.font = `800 170px ${FONT}`;
  ctx.fillText(fmt(r.minutes), pad, 420);
  ctx.font = `600 46px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText('minutes of music', pad, 490);

  ctx.fillStyle = 'rgba(244,220,241,0.85)';
  ctx.font = `700 38px ${FONT}`;
  ctx.fillText('TOP SONGS', pad, 600);
  let y = 640; // 5 rows of 140 end at 1340, the stats at ~1610, well above the footer (1750)
  r.top.slice(0, 5).forEach((s, i) => {
    const art = arts[i];
    if (art) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect?.(pad, y, 108, 108, 18);
      ctx.clip();
      const k = Math.max(108 / art.width, 108 / art.height);
      ctx.drawImage(art, pad + (108 - art.width * k) / 2, y + (108 - art.height * k) / 2, art.width * k, art.height * k);
      ctx.restore();
    }
    ctx.fillStyle = '#fff';
    ctx.font = `800 44px ${FONT}`;
    const t0 = name(s.track);
    const t = t0.length > 26 ? t0.slice(0, 25) + '…' : t0;
    ctx.fillText(`${i + 1}. ${t}`, pad + 136, y + 48);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = `500 34px ${FONT}`;
    const ar = String(s.track.artist || '');
    ctx.fillText(ar.length > 34 ? ar.slice(0, 33) + '…' : ar, pad + 136, y + 92);
    y += 140;
  });

  y += 60;
  const col = (label, value, x) => {
    ctx.fillStyle = 'rgba(244,220,241,0.85)';
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(label, x, y);
    ctx.fillStyle = '#fff';
    ctx.font = `800 52px ${FONT}`;
    const v = value.length > 16 ? value.slice(0, 15) + '…' : value;
    ctx.fillText(v, x, y + 70);
  };
  col('TOP ARTIST', r.artists[0]?.artist || '—', pad);
  col('SONGS', fmt(r.songs), W / 2 + 60);
  y += 150;
  col('DAYS WITH MUSIC', String(r.days), pad);
  col(p.year ? 'I AM' : 'NEW FINDS', p.year ? personality(r).name.replace(/^The /, '') : fmt(r.fresh), W / 2 + 60);

  if (logo) ctx.drawImage(logo, pad, H - 170, 86, 60);
  ctx.fillStyle = '#fff';
  ctx.font = `700 44px ${FONT}`;
  ctx.fillText('Neevora', pad + 104, H - 124);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = `500 30px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('Music Beyond Listening', W - pad, H - 126);
  ctx.textAlign = 'left';
}

const lite = () => document.documentElement.classList.contains('lite') || matchMedia('(prefers-reduced-motion: reduce)').matches;

// A number that counts up when its slide appears.
function CountUp({ to, ms = 1400 }) {
  const [n, setN] = useState(() => (lite() ? to : 0));
  useEffect(() => {
    if (lite()) return setN(to);
    let raf;
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return fmt(n);
}

// The story's soundtrack: a song sample per slide, faded in and out between songs.
function useSoundtrack(tune, on) {
  const audio = useRef(null);
  const playing = useRef(null);
  const fade = useRef(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const a = new Audio();
    a.loop = true;
    a.volume = 0;
    a.preload = 'auto';
    audio.current = a;
    return () => {
      clearInterval(fade.current);
      a.pause();
      a.removeAttribute('src');
      a.load();
    };
  }, []);
  const fadeTo = (target, then) => {
    const a = audio.current;
    clearInterval(fade.current);
    fade.current = setInterval(() => {
      const v = a.volume + (target > a.volume ? 0.08 : -0.08);
      if ((target > a.volume && v >= target) || (target <= a.volume && v <= target)) {
        a.volume = Math.max(0, Math.min(1, target));
        clearInterval(fade.current);
        then?.();
      } else a.volume = Math.max(0, Math.min(1, v));
    }, 40);
  };
  const start = () => {
    const a = audio.current;
    a.play().then(
      () => {
        setBlocked(false);
        fadeTo(0.85);
      },
      () => setBlocked(true), // the browser wants a tap first
    );
  };
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (!on || !tune) {
      fadeTo(0, () => a.pause());
      return;
    }
    if (playing.current === tune.src) {
      if (a.paused) start();
      else fadeTo(0.85);
      return;
    }
    fadeTo(0, () => {
      playing.current = tune.src;
      a.src = tune.src;
      start();
    });
  }, [tune?.src, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return { blocked, unblock: start };
}

// "Guess first": pick an answer, then see the real one.
function Guess({ slide, answered, onAnswer }) {
  const [picked, setPicked] = useState(null);
  const r = slide.reveal;
  if (!answered) {
    return (
      <>
        <h2 className="recap-question">{slide.question}</h2>
        <div className="recap-options">
          {slide.options.map((o, k) => (
            <button
              key={o}
              className={'recap-option' + (picked === o ? ' picked' : '')}
              style={{ '--k': k }}
              onClick={() => {
                setPicked(o);
                onAnswer(o === slide.answer);
              }}
            >
              {o}
            </button>
          ))}
        </div>
        <p className="recap-sub recap-hint">Tap your guess</p>
      </>
    );
  }
  return (
    <>
      <p className={'recap-verdict ' + (answered === 'right' ? 'right' : 'wrong')}>{answered === 'right' ? 'You know yourself! ✨' : 'Not quite! It was…'}</p>
      {r.kind === 'count' ? (
        <>
          <div className="recap-big">
            <CountUp to={r.to} />
          </div>
          <div className="recap-unit">{r.unit}</div>
          <p className="recap-sub">{r.sub}</p>
          {r.small && <p className="recap-sub recap-small">{r.small}</p>}
        </>
      ) : (
        <>
          {r.art ? <img className={'recap-cover recap-pop' + (r.round ? ' round' : '')} src={r.art} alt="" /> : <div className="recap-cover recap-cover--none round"><Icon name="music" size={64} /></div>}
          <h2 className="recap-title">{r.title}</h2>
          <p className="recap-sub">{r.sub}</p>
        </>
      )}
    </>
  );
}

function Story({ r, p, rank, onClose }) {
  const slides = useMemo(() => slidesFor(r, p, rank), [r, p, rank]);
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const [answers, setAnswers] = useState({}); // slide key -> 'right' | 'wrong'
  const [sound, setSound] = useState(() => slides.some((s) => s.music));
  const canvas = useRef(null);
  const slide = slides[i];
  const waiting = slide.kind === 'guess' && !answers[slide.key];
  const paused = held || waiting || slide.kind === 'share';
  const ms = slide.ms || SLIDE_MS;
  const go = (d) => setI((k) => Math.max(0, Math.min(slides.length - 1, k + d)));
  const { blocked, unblock } = useSoundtrack(slide.music, sound);

  // The story's music takes over from whatever was playing, which carries on after.
  useEffect(() => {
    if (!slides.some((s) => s.music) || !player.get().playing) return;
    togglePlay();
    return () => {
      if (!player.get().playing) togglePlay();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => go(1), ms);
    return () => clearTimeout(t);
  }, [i, paused, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (slide.kind === 'share' && canvas.current) drawRecapCard(canvas.current, r, p);
  }, [slide.kind, r, p]);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') onClose();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose]); // eslint-disable-line react-hooks/exhaustive-deps

  const tap = (e) => {
    if (e.target.closest('button')) return;
    if (blocked && sound) unblock();
    go(e.clientX < window.innerWidth / 3 ? -1 : 1);
  };
  const act = async (fn) => {
    try {
      fn(await canvasBlob(canvas.current));
    } catch (e) {
      toast(e.message);
    }
  };
  const [c1, c2, bg] = slide.theme;
  return (
    <div
      className="recap-story"
      onClick={tap}
      onPointerDown={() => setHeld(true)}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      role="dialog"
      aria-label={`Your ${p.title} in music`}
      style={{ '--c1': c1, '--c2': c2, '--bg': bg }}
    >
      <div className="recap-bg" key={'bg' + i} aria-hidden="true" />
      <div className="recap-bars">
        {slides.map((s, k) => (
          <span key={s.key} className={k < i ? 'done' : k === i ? 'now' + (paused ? ' paused' : '') : ''} style={{ '--d': (s.ms || SLIDE_MS) + 'ms' }} />
        ))}
      </div>
      <div className="recap-tools">
        {slides.some((s) => s.music) && (
          <button className={'icon-btn recap-sound' + (sound ? '' : ' off')} aria-label={sound ? 'Turn the music off' : 'Turn the music on'} aria-pressed={sound} onClick={() => (setSound((x) => !x), blocked && unblock())}>
            <Icon name="volume" size={20} />
          </button>
        )}
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={22} />
        </button>
      </div>
      {sound && blocked && (
        <button className="chip recap-tapsound" onClick={unblock}>
          <Icon name="volume" size={14} /> Tap for sound
        </button>
      )}
      <div className={'recap-slide recap-slide--' + slide.kind} key={slide.key}>
        <p className="recap-eyebrow">{slide.eyebrow}</p>
        {slide.kind === 'hello' && (
          <>
            <div className="recap-big recap-hello">{slide.big}</div>
            <div className="recap-unit">{slide.unit}</div>
            <p className="recap-sub">{slide.sub}</p>
          </>
        )}
        {slide.kind === 'big' && (
          <>
            <div className={'recap-big' + (slide.small ? ' recap-big--words' : '')}>{slide.count != null ? <CountUp to={slide.count} ms={1000} /> : slide.big}</div>
            {slide.unit && <div className="recap-unit">{slide.unit}</div>}
            {slide.sub && <p className="recap-sub">{slide.sub}</p>}
          </>
        )}
        {slide.kind === 'guess' && <Guess slide={slide} answered={answers[slide.key]} onAnswer={(ok) => setAnswers((x) => ({ ...x, [slide.key]: ok ? 'right' : 'wrong' }))} />}
        {slide.kind === 'cover' && (
          <>
            {slide.art ? <img className={'recap-cover recap-pop' + (slide.round ? ' round' : '')} src={slide.art} alt="" /> : <div className="recap-cover recap-cover--none"><Icon name="music" size={64} /></div>}
            <h2 className="recap-title">{slide.title}</h2>
            <p className="recap-sub">{slide.sub}</p>
          </>
        )}
        {slide.kind === 'countdown' && (
          <ol className="recap-countdown" style={{ '--n': slide.items.length }}>
            {slide.items.map((it, k) => (
              <li key={k} className={k === 0 ? 'first' : ''} style={{ '--k': slide.items.length - 1 - k }}>
                <b className="recap-rank">{k + 1}</b>
                {it.art ? <img src={it.art} alt="" /> : <span className="recap-noart" />}
                <span>
                  <strong>{it.title}</strong>
                  <small>{it.sub}</small>
                </span>
              </li>
            ))}
          </ol>
        )}
        {slide.kind === 'clock' && (
          <>
            <div className="recap-clock">
              {slide.hours.map((n, h) => (
                <span key={h} className={h === slide.peak ? 'peak' : ''} style={{ '--h': Math.max(4, (n / Math.max(1, slide.hours[slide.peak])) * 100) + '%', '--k': h }}>
                  <i />
                </span>
              ))}
            </div>
            <div className="recap-clock-labels">
              <span>12 AM</span>
              <span>6 AM</span>
              <span>12 PM</span>
              <span>6 PM</span>
              <span>12 AM</span>
            </div>
            <p className="recap-sub">{slide.sub}</p>
          </>
        )}
        {slide.kind === 'genres' && (
          <>
            <div className="recap-genres">
              {slide.items.map((g, k) => (
                <div key={g.name} style={{ '--w': g.share + '%', '--k': k }}>
                  <span>{g.name}</span>
                  <i />
                  <b>{g.share}%</b>
                </div>
              ))}
            </div>
            <p className="recap-sub">{slide.sub}</p>
          </>
        )}
        {slide.kind === 'who' && (
          <>
            <div className="recap-aura" aria-hidden="true">
              {slide.icon}
            </div>
            <div className="recap-big recap-big--words">{slide.big}</div>
            <p className="recap-sub">{slide.sub}</p>
          </>
        )}
        {slide.kind === 'months' && (
          <>
            <div className="recap-months">
              {slide.months.map((m, k) => (
                <span key={m.name} className={m === slide.best ? 'best' : ''} style={{ '--h': Math.max(2, (m.minutes / Math.max(1, slide.best.minutes)) * 100) + '%', '--k': k }}>
                  <i />
                  <em>{m.name[0]}</em>
                </span>
              ))}
            </div>
            <p className="recap-sub">
              {slide.best.name} was your biggest month: {fmt(slide.best.minutes)} minutes
            </p>
          </>
        )}
        {slide.kind === 'list' && (
          <ol className="recap-list">
            {slide.items.map((it, k) => (
              <li key={k} style={{ '--k': k }}>
                <b className="recap-rank">{k + 1}</b>
                {it.art ? <img className={it.round ? 'round' : ''} src={it.art} alt="" /> : <span className="recap-noart" />}
                <span>
                  <strong>{it.title}</strong>
                  <small>{it.sub}</small>
                </span>
              </li>
            ))}
          </ol>
        )}
        {slide.kind === 'share' && (
          <>
            <canvas ref={canvas} className="recap-card" />
            <div className="recap-actions">
              <button className="btn" onClick={() => act((b) => saveImage(b, { name: `Neevora ${p.title}` }).then(() => toast('Saved to your pictures')))}>
                <Icon name="download" size={18} /> Save
              </button>
              <button className="btn btn--accent" onClick={() => act((b) => shareImage(b, { name: `Neevora ${p.title}`, title: 'Share your recap', text: `My ${p.title} in music on Neevora` }))}>
                <Icon name="link" size={18} /> Share
              </button>
              <button className="btn" onClick={() => (setAnswers({}), setI(0))}>
                <Icon name="refresh" size={18} /> Watch again
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function Recap() {
  const songs = useStore(history, (h) => h.songs);
  const priv = useStore(settings, (s) => s.privateSession);
  const all = useMemo(() => periods(), []);
  const hash = useHash();
  const qs = hash.split('?')[1] || '';
  const [pid, setPid] = useState(() => new URLSearchParams(qs).get('p') || 'month');
  const p = all.find((x) => x.id === pid || x.alias === pid) || all[0];
  const r = useMemo(() => makeRecap(p), [p, songs]); // eslint-disable-line react-hooks/exhaustive-deps
  // Where you stand among all listeners (Wrapped only; skipped quietly when offline).
  const [rank, setRank] = useState(undefined); // undefined: still asking; null: none
  useEffect(() => {
    setRank(p.year ? undefined : null);
    if (!p.year) return;
    let alive = true;
    api
      .board('year', p.year)
      .then((d) => alive && setRank(d.me ? { ...d.me, total: d.total } : null))
      .catch(() => alive && setRank(null));
    return () => {
      alive = false;
    };
  }, [p.year]);
  // The story, frozen when it opens (songs played meanwhile don't move the slides).
  const [story, setStory] = useState(null);
  const open = () => setStory({ r, p, rank: rank || null });
  // Opened from the Wrapped notification or pop-up (#/recap?p=wrapped&play=1),
  // also while this page is already open: straight into the story.
  const [wantPlay, setWantPlay] = useState(() => new URLSearchParams(qs).get('play') === '1');
  useEffect(() => {
    const q = new URLSearchParams(qs);
    if (q.get('p')) setPid(q.get('p'));
    if (q.get('play') === '1') setWantPlay(true);
  }, [qs]);
  useEffect(() => {
    if (!wantPlay) return;
    if (p.year) markWrappedSeen();
    if (r.plays < 3) return setWantPlay(false);
    // Wait (briefly) for the ranking, so the story has it from the start.
    if (rank === undefined) {
      const t = setTimeout(() => setRank((x) => (x === undefined ? null : x)), 2500);
      return () => clearTimeout(t);
    }
    setWantPlay(false);
    open();
  }, [wantPlay, rank, r, p]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="page n2 recap-page">
      <h1 className="page-title">Your music recap</h1>
      <p className="muted page-lead">Made from your own listening on this device. Nothing leaves your phone.</p>
      {priv && <p className="note">Private listening is on: songs you play now aren't counted.</p>}
      <div className="segmented recap-periods" role="radiogroup" aria-label="Period">
        <GlidePill />
        {all.map((x) => (
          <button key={x.id} role="radio" aria-checked={x.id === p.id} className={x.id === p.id ? 'on' : ''} onClick={() => setPid(x.id)}>
            {x.label}
          </button>
        ))}
      </div>
      {r.plays < 3 ? (
        <Empty icon="clock" title={`Not enough music in ${p.title} yet`}>
          Play a few more songs and your recap fills itself in.
        </Empty>
      ) : (
        <>
          <button className="recap-hero" onClick={open}>
            <span className="recap-hero-eyebrow">{p.year ? `Neevora Wrapped ${p.title}` : `Your ${p.title} in music`}</span>
            <span className="recap-hero-big">{fmt(r.minutes)}</span>
            <span className="recap-hero-unit">minutes · {fmt(r.songs)} songs · {fmt(r.artistCount)} artists</span>
            <span className="btn btn--accent recap-hero-play">
              <Icon name="play" size={18} /> Play your story
            </span>
          </button>
          <section className="section">
            <div className="section-head">
              <h2>Top songs</h2>
              <button className="chip" onClick={() => playList(r.topTracks, 0, 'recap:' + p.id)}>
                <Icon name="play" size={14} /> Play them all
              </button>
            </div>
            <ol className="recap-rows">
              {r.top.map((s, k) => (
                <li key={s.track.id}>
                  <b>{k + 1}</b>
                  {s.track.artwork ? <img src={s.track.artwork} alt="" /> : <span className="recap-noart" />}
                  <span>
                    <strong>{s.track.title}</strong>
                    <small>
                      {s.track.artist} · {s.plays} plays
                    </small>
                  </span>
                </li>
              ))}
            </ol>
          </section>
          {r.artists.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2>Top artists</h2>
              </div>
              <div className="chips">
                {r.artists.map((a) => (
                  <button key={a.artist} className="chip" onClick={() => playList(a.tracks, 0, 'recap-artist:' + a.artist)}>
                    <Icon name="play" size={14} /> {a.artist} · {a.plays}
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
      {story && (
        <OnTop>
          <Story r={story.r} p={story.p} rank={story.rank} onClose={() => setStory(null)} />
        </OnTop>
      )}
    </div>
  );
}
