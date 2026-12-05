// Your music recap: this month, last month or this year, from your own
// listening on this device. A story you tap through, and a picture to share.
import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { Empty } from '../components/common.jsx';
import { OnTop } from '../components/Modal.jsx';
import { useStore } from '../lib/store.js';
import { canvasBlob, loadImage, saveImage, shareImage } from '../lib/shareimage.js';
import { history } from '../state/history.js';
import { playList } from '../state/player.js';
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

function slidesFor(r, p, rank) {
  const top = r.top[0];
  const a = r.artists[0];
  const wrapped = Boolean(p.year);
  const who = wrapped ? personality(r) : null;
  const months = r.months?.filter((m) => m.minutes > 0) || [];
  const monthTops = r.months?.filter((m) => m.top).map((m) => ({ art: m.top.track.artwork, title: m.top.track.title, sub: `${m.name} · ${by(m.top.track)}` })) || [];
  return [
    wrapped && { key: 'hello', kind: 'big', eyebrow: 'Neevora Wrapped', big: p.title, unit: 'your year in music', sub: 'Tap to go on, hold to pause' },
    { key: 'intro', kind: 'big', eyebrow: `Your ${p.title} in music`, big: fmt(r.minutes), unit: 'minutes of music', sub: `${fmt(r.plays)} plays · ${fmt(r.songs)} songs · ${fmt(r.artistCount)} artists` },
    top && { key: 'song', kind: 'cover', eyebrow: 'Your song', art: top.track.artwork, title: top.track.title, sub: `${by(top.track)} · played ${top.plays} time${top.plays === 1 ? '' : 's'}` },
    r.top.length > 1 && { key: 'songs', kind: 'list', eyebrow: 'Your top songs', items: r.top.map((s) => ({ art: s.track.artwork, title: name(s.track), sub: `${by(s.track)} · ${s.plays} plays` })) },
    a && { key: 'artist', kind: 'cover', round: true, eyebrow: 'Your artist', art: a.art, title: a.artist, sub: `${a.plays} plays` },
    r.artists.length > 1 && { key: 'artists', kind: 'list', eyebrow: 'Your top artists', items: r.artists.map((x) => ({ art: x.art, title: x.artist, sub: `${x.plays} plays`, round: true })) },
    (r.when || r.genres.length) && {
      key: 'vibe',
      kind: 'big',
      eyebrow: 'Your vibe',
      big: r.when ? `${r.when[0].toUpperCase()}${r.when.slice(1)}s` : r.genres[0],
      unit: r.when ? 'are when you listen most' : 'is your sound',
      sub: r.genres.length ? `Mostly ${r.genres.join(', ')}` : '',
    },
    months.length > 1 && { key: 'months', kind: 'months', eyebrow: 'Your year, month by month', months: r.months, best: [...months].sort((x, y) => y.minutes - x.minutes)[0] },
    monthTops.length > 2 && { key: 'monthtops', kind: 'list', eyebrow: 'Each month’s song', items: monthTops.slice(-6), scroll: true },
    who && { key: 'who', kind: 'big', eyebrow: 'Your listening personality', big: who.name, unit: '', sub: who.about, small: true },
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
      big: String(r.days),
      unit: `day${r.days === 1 ? '' : 's'} with music`,
      sub: [r.streak > 1 && `${r.streak} days in a row at best`, r.fresh > 0 && `${r.fresh} new song${r.fresh === 1 ? '' : 's'} discovered`].filter(Boolean).join(' · '),
    },
    { key: 'share', kind: 'share', eyebrow: 'Thanks for listening', title: `Your ${p.title} in music` },
  ].filter(Boolean);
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
  ctx.fillText('TOP SONGS', pad, 640);
  let y = 690;
  r.top.slice(0, 5).forEach((s, i) => {
    const art = arts[i];
    if (art) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect?.(pad, y, 120, 120, 20);
      ctx.clip();
      const k = Math.max(120 / art.width, 120 / art.height);
      ctx.drawImage(art, pad + (120 - art.width * k) / 2, y + (120 - art.height * k) / 2, art.width * k, art.height * k);
      ctx.restore();
    }
    ctx.fillStyle = '#fff';
    ctx.font = `800 44px ${FONT}`;
    const t0 = name(s.track);
    const t = t0.length > 26 ? t0.slice(0, 25) + '…' : t0;
    ctx.fillText(`${i + 1}. ${t}`, pad + 150, y + 54);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = `500 34px ${FONT}`;
    const ar = String(s.track.artist || '');
    ctx.fillText(ar.length > 34 ? ar.slice(0, 33) + '…' : ar, pad + 150, y + 100);
    y += 160;
  });

  y += 40;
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
  y += 170;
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

function Story({ r, p, rank, onClose }) {
  const slides = useMemo(() => slidesFor(r, p, rank), [r, p, rank]);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const canvas = useRef(null);
  const slide = slides[i];
  useEffect(() => {
    if (paused || slide.kind === 'share') return;
    const t = setTimeout(() => setI((k) => Math.min(slides.length - 1, k + 1)), SLIDE_MS);
    return () => clearTimeout(t);
  }, [i, paused, slide.kind, slides.length]);
  useEffect(() => {
    if (slide.kind === 'share' && canvas.current) drawRecapCard(canvas.current, r, p);
  }, [slide.kind, r, p]);
  const tap = (e) => {
    if (e.target.closest('button')) return;
    const left = e.clientX < window.innerWidth / 3;
    setI((k) => Math.max(0, Math.min(slides.length - 1, k + (left ? -1 : 1))));
  };
  const act = async (fn) => {
    try {
      fn(await canvasBlob(canvas.current));
    } catch (e) {
      toast(e.message);
    }
  };
  return (
    <div className="recap-story" onClick={tap} onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerCancel={() => setPaused(false)} role="dialog" aria-label={`Your ${p.title} in music`}>
      <div className="recap-bars">
        {slides.map((s, k) => (
          <span key={s.key} className={k < i ? 'done' : k === i ? 'now' + (paused || s.kind === 'share' ? ' paused' : '') : ''} style={{ '--d': SLIDE_MS + 'ms' }} />
        ))}
      </div>
      <button className="icon-btn recap-close" aria-label="Close" onClick={onClose}>
        <Icon name="close" size={22} />
      </button>
      <div className={'recap-slide recap-slide--' + slide.kind} key={slide.key}>
        <p className="recap-eyebrow">{slide.eyebrow}</p>
        {slide.kind === 'big' && (
          <>
            <div className={'recap-big' + (slide.small ? ' recap-big--words' : '')}>{slide.big}</div>
            {slide.unit && <div className="recap-unit">{slide.unit}</div>}
            {slide.sub && <p className="recap-sub">{slide.sub}</p>}
          </>
        )}
        {slide.kind === 'cover' && (
          <>
            {slide.art ? <img className={'recap-cover' + (slide.round ? ' round' : '')} src={slide.art} alt="" /> : <div className="recap-cover recap-cover--none"><Icon name="music" size={64} /></div>}
            <h2 className="recap-title">{slide.title}</h2>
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
