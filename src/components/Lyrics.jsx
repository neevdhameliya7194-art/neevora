import { Fragment, memo, useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Spinner } from './common.jsx';
import { useStore } from '../lib/store.js';
import { lineAt } from '../lib/lrc.js';
import { api } from '../lib/api.js';
import { player, seek } from '../state/player.js';
import { clock, lyrics, lyricsPrefs, nudge, pickVersion, retryLyrics, setScript } from '../state/lyrics.js';
import { openNowPlaying, toast } from '../state/ui.js';
import LyricsCard, { MAX_LINES } from './LyricsCard.jsx';
import Karaoke from './Karaoke.jsx';

const SCRIPT_NAME = { latin: 'English letters', native: 'Original script' };

// One lyric line; only the line being sung updates every frame (see below).
const Line = memo(function Line({ line, index, state, onPick }) {
  if (line.gap) return <div className={'ly-line ly-gap ' + state} data-i={index} aria-hidden="true">♪</div>;
  return (
    <p className={'ly-line ' + state} data-i={index} onClick={() => onPick(line)}>
      {line.words.map((w, k) => (
        <span key={k} className="ly-word">
          {w.text}{' '}
        </span>
      ))}
    </p>
  );
});

// The AI's explanation of these lyrics, fetched once per song.
const meanings = new Map();
function useMeaning(track, lines) {
  const key = track ? track.id + ':' + lines.length : null;
  const [st, setSt] = useState({ key: null, status: 'idle', data: null });
  useEffect(() => {
    if (!key || lines.length < 2) return;
    if (meanings.has(key)) return setSt({ key, status: 'ready', data: meanings.get(key) });
    let alive = true;
    setSt({ key, status: 'loading', data: null });
    api.aiMeaning(track, lines).then(
      (data) => {
        meanings.set(key, data);
        if (alive) setSt({ key, status: 'ready', data });
      },
      (e) => alive && setSt({ key, status: 'error', data: null, error: e.message }),
    );
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return st.key === key ? st : { status: key ? 'loading' : 'idle', data: null };
}

function MeaningHead({ meaning }) {
  if (meaning.status === 'loading') {
    return (
      <p className="ly-meaning ly-meaning--head">
        <Spinner size={14} /> Understanding the song…
      </p>
    );
  }
  if (meaning.status === 'error') {
    // Technical errors (no connection, the cloud busy) get a plain message.
    const plain = meaning.error && !/endpoint|cloud error|request failed|failed to fetch|network/i.test(meaning.error) ? meaning.error : "Couldn't explain this song right now. Check your connection and try again later.";
    return <p className="ly-note">{plain}</p>;
  }
  if (!meaning.data) return null;
  return (
    <p className="ly-meaning ly-meaning--head">
      <Icon name="star" size={14} /> {meaning.data.summary || 'What the song says, part by part:'}
    </p>
  );
}

const MeaningNote = ({ text }) => (
  <p className="ly-meaning">
    <Icon name="star" size={12} /> {text}
  </p>
);

function useCurrentVersion() {
  const st = useStore(lyrics);
  const script = useStore(lyricsPrefs, (p) => p.script);
  return { st, version: pickVersion(st.versions, script) };
}

export default function Lyrics({ big = false }) {
  const { st, version } = useCurrentVersion();
  const trackId = useStore(player, (s) => s.queue[s.index]?.id);
  const track = useStore(player, (s) => s.queue[s.index]);
  const mode = useStore(player, (s) => s.mode);
  const videoLength = useStore(player, (s) => s.duration);
  const offset = useStore(lyricsPrefs, (p) => p.offsets[trackId] || 0);
  const [active, setActive] = useState(-1);
  const box = useRef(null);
  const userScrolled = useRef(0);
  // Lyrics card: choosing lines (null = not choosing), then the card dialog.
  const [picking, setPicking] = useState(null);
  const [card, setCard] = useState(null);
  // Karaoke: the timed lyrics full screen, for singing along.
  const [karaoke, setKaraoke] = useState(false);
  const closeKaraoke = useCallback(() => setKaraoke(false), []);
  useEffect(() => setPicking(null), [trackId]);

  const lines = version?.lines;
  const wordIndex = [];
  if (lines) {
    let n = 0;
    lines.forEach((l, i) => (wordIndex[i] = l.gap ? null : n++));
  }
  // Tap a line to jump the song there.
  const pick = useCallback((l) => seek(Math.max(0, l.t - offset)), [offset]);
  // Every line of words, for choosing lines for a card.
  const allLines = lines ? lines.filter((l) => !l.gap).map((l) => l.text || l.words.map((w) => w.text).join(' ')) : String(version?.plain || '').split('\n').map((t) => t.trim()).filter(Boolean);
  // Explain: what every few lines mean (Neevora cloud AI; once per song, kept for everyone).
  const explain = useStore(lyricsPrefs, (p) => !!p.explain);
  const meaning = useMeaning(explain && !picking ? track : null, allLines);
  // Where each part's meaning goes: after its last line (counting lines with words only).
  const meaningAfter = new Map((meaning.data?.groups || []).map((g) => [g.to, g.meaning]));
  const togglePick = (i) =>
    setPicking((p) => {
      const has = p.includes(i);
      if (!has && p.length >= MAX_LINES) {
        toast(`Up to ${MAX_LINES} lines fit on a card`);
        return p;
      }
      return has ? p.filter((k) => k !== i) : [...p, i].sort((a, b) => a - b);
    });
  // Previews are 30-second clips from somewhere in the song, so their clock
  // doesn't match the lyrics: show the words without timing.
  const synced = !!lines && mode !== 'preview';

  // Every animation frame: find the line being sung and fill its words
  // (not while Karaoke covers the screen: it does its own).
  useEffect(() => {
    if (!synced || karaoke) return;
    let raf;
    let current = -2;
    const frame = () => {
      const t = clock() + offset;
      const i = lineAt(lines, t);
      if (i !== current) {
        current = i;
        setActive(i);
      }
      const el = box.current?.querySelector(`.ly-line[data-i="${i}"]`);
      const line = lines[i];
      if (el && line && !line.gap) {
        const spans = el.children;
        for (let k = 0; k < line.words.length && k < spans.length; k++) {
          const w = line.words[k];
          const fill = t <= w.t ? 0 : t >= w.end ? 1 : (t - w.t) / (w.end - w.t);
          spans[k].style.setProperty('--fill', fill.toFixed(3));
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [synced, lines, offset, karaoke]);

  // Keep the sung line in the middle, unless the listener is scrolling.
  useEffect(() => {
    if (!synced || karaoke || active < 0) return;
    if (Date.now() - userScrolled.current < 4000) return;
    const el = box.current?.querySelector(`.ly-line[data-i="${active}"]`);
    const scroller = box.current?.closest('.np-scroll');
    if (!el || !scroller) return;
    const r = el.getBoundingClientRect();
    const s = scroller.getBoundingClientRect();
    scroller.scrollBy({ top: r.top - s.top - s.height * 0.38, behavior: 'smooth' });
  }, [active, synced, karaoke]);

  useEffect(() => {
    const scroller = box.current?.closest('.np-scroll');
    if (!scroller) return;
    const mark = () => (userScrolled.current = Date.now());
    scroller.addEventListener('wheel', mark, { passive: true });
    scroller.addEventListener('touchmove', mark, { passive: true });
    return () => {
      scroller.removeEventListener('wheel', mark);
      scroller.removeEventListener('touchmove', mark);
    };
  }, []);

  // Karaoke stays open across songs; while lyrics load (or a song has no
  // timed lyrics) it says so instead of disappearing.
  const sing = karaoke ? <Karaoke lines={synced ? lines : null} waiting={['loading', 'idle', 'writing'].includes(st.status)} offset={offset} track={track} onClose={closeKaraoke} /> : null;
  const withSing = (node) => (sing ? (
    <>
      {node}
      {sing}
    </>
  ) : (
    node
  ));

  if (!track) return withSing(<p className="muted pad">Play a song to see its lyrics.</p>);
  if (st.status === 'loading' || (st.status === 'idle' && track)) {
    return withSing(
      <div className="ly-empty">
        <Spinner size={22} /> Finding lyrics…
      </div>
    );
  }
  if (st.status === 'writing') {
    return withSing(
      <div className="ly-empty">
        <Spinner size={22} /> Writing this song's lyrics with AI… (only the first time; about half a minute)
      </div>
    );
  }
  if (st.status === 'error') {
    return withSing(
      <div className="ly-empty">
        Couldn't load lyrics.
        <button className="btn" onClick={retryLyrics}>
          Try again
        </button>
      </div>
    );
  }
  if (!version) {
    return withSing(
      <div className="ly-empty">
        <Icon name="music" size={30} />
        {st.instrumental ? 'This song is instrumental.' : "Lyrics aren't available for this song yet."}
        {!st.instrumental && track?.title && (
          <a
            className="link-accent ly-web"
            href={'https://www.google.com/search?q=' + encodeURIComponent(`${track.title.replace(/\s*[([].*$/, '')} ${String(track.artist || '').split(/,|&/)[0]} lyrics`)}
            target="_blank"
            rel="noreferrer"
          >
            Search the web for the words →
          </a>
        )}
      </div>
    );
  }

  const other = st.versions.find((v) => v !== version);
  // The video runs longer than the song (an intro or outro): timing may need a nudge.
  const longerVideo = mode === 'yt' && videoLength - track.duration / 1000 > 3;

  return (
    <div className={'lyrics' + (big ? ' lyrics--big' : '') + (synced ? ' is-synced' : '')} ref={box}>
      <div className="ly-tools">
        {allLines.length > 1 && (
          <button className={'chip' + (explain ? ' on' : '')} onClick={() => lyricsPrefs.set({ explain: !explain })} aria-pressed={explain} title="What every few lines mean, explained by AI">
            <Icon name="star" size={14} /> {explain ? 'Hide meaning' : 'Explain'}
          </button>
        )}
        {synced && (
          <button className="chip" onClick={() => setKaraoke(true)} title="Sing along: big lyrics, full screen">
            <Icon name="music" size={14} /> Karaoke
          </button>
        )}
        <a className="chip" href="#/meaning" title="Language, themes and a translation of these lyrics">
          Translate
        </a>
        {allLines.length > 0 && (
          <button className={'chip' + (picking ? ' on' : '')} onClick={() => setPicking((p) => (p ? null : []))} title="Pick lines and share them as a picture">
            <Icon name="image" size={14} /> {picking ? 'Cancel' : 'Lyrics card'}
          </button>
        )}
        {other && (
          <button className="chip" onClick={() => setScript(other.script)} title={`Show lyrics in ${SCRIPT_NAME[other.script].toLowerCase()}`}>
            {other.script === 'latin' ? 'Aa' : 'अ'} {SCRIPT_NAME[other.script]}
          </button>
        )}
        {synced && (
          <span className="ly-sync" role="group" aria-label="Lyrics timing">
            <button className="icon-btn" aria-label="Show lyrics later" onClick={() => nudge(trackId, -0.25)}>
              <Icon name="chevron-left" size={16} />
            </button>
            <span className="ly-offset" title="Timing adjustment for this song">
              {offset ? `${offset > 0 ? '+' : ''}${offset.toFixed(2)}s` : 'In sync'}
            </span>
            <button className="icon-btn" aria-label="Show lyrics earlier" onClick={() => nudge(trackId, 0.25)}>
              <Icon name="chevron-right" size={16} />
            </button>
          </span>
        )}
      </div>

      {!synced && (
        <p className="ly-note">
          {version.original
            ? `Words from the original “${version.original}”. This version is paced differently, so they aren't timed.`
            : version.from
            ? `Words from ${version.from}'s recording of this song (a traditional song: the words are the same), so they aren't timed to this one.`
            : mode === 'preview'
              ? 'Previews are short clips, so lyrics only follow along with full songs.'
              : "These lyrics aren't timed, so they won't follow along."}
        </p>
      )}
      {version.ai && <p className="ly-note">These lyrics were written by AI from the song's own audio, so a few words may be wrong.</p>}
      {explain && !picking && <MeaningHead meaning={meaning} />}
      {synced && longerVideo && !offset && (
        <p className="ly-note">This video has an intro or outro. If the lyrics run early or late, use the arrows above.</p>
      )}

      {picking ? (
        <div className="ly-pick">
          <p className="ly-note">Tap up to {MAX_LINES} lines for your card.</p>
          {allLines.map((text, i) => (
            <button key={i} className={'ly-pick-line' + (picking.includes(i) ? ' on' : '')} onClick={() => togglePick(i)} aria-pressed={picking.includes(i)}>
              {text}
            </button>
          ))}
          <div className="ly-pick-bar">
            <button className="btn btn--accent" disabled={!picking.length} onClick={() => setCard(picking.map((i) => allLines[i]))}>
              <Icon name="image" size={18} /> Make card{picking.length ? ` (${picking.length})` : ''}
            </button>
          </div>
        </div>
      ) : synced ? (
        <div className="ly-lines">
          {lines.map((line, i) => {
            const n = wordIndex[i];
            const note = explain && n != null ? meaningAfter.get(n) : null;
            return (
              <Fragment key={i}>
                <Line line={line} index={i} state={i === active ? 'is-active' : i < active ? 'is-past' : ''} onPick={pick} />
                {note && <MeaningNote text={note} />}
              </Fragment>
            );
          })}
        </div>
      ) : (
        explain && meaning.data ? (
          <div className="ly-plain ly-plain--explained">
            {allLines.map((text, n) => (
              <Fragment key={n}>
                <p className="ly-plain-line">{text}</p>
                {meaningAfter.get(n) && <MeaningNote text={meaningAfter.get(n)} />}
              </Fragment>
            ))}
          </div>
        ) : (
          <div className="ly-plain">{version.plain || (version.lines || []).map((l) => l.text).join('\n')}</div>
        )
      )}
      {!trackId?.startsWith('own:') && !version.ai && <p className="ly-credit">Lyrics from LRCLIB</p>}
      {sing}
      {card && (
        <LyricsCard
          lines={card}
          track={track}
          onClose={() => {
            setCard(null);
            setPicking(null);
          }}
        />
      )}
    </div>
  );
}

// Small "now singing" card for the Playing tab.
export function LyricsPreview() {
  const { version } = useCurrentVersion();
  const mode = useStore(player, (s) => s.mode);
  const trackId = useStore(player, (s) => s.queue[s.index]?.id);
  const offset = useStore(lyricsPrefs, (p) => p.offsets[trackId] || 0);
  const [i, setI] = useState(-1);
  const lines = version?.lines;
  const synced = !!lines && mode !== 'preview';

  useEffect(() => {
    if (!synced) return;
    const id = setInterval(() => setI(lineAt(lines, clock() + offset)), 200);
    return () => clearInterval(id);
  }, [synced, lines, offset]);

  if (!version) return null;
  const text = synced ? lines.slice(Math.max(0, i), Math.max(0, i) + 6).filter((l) => !l.gap).slice(0, 3) : null;
  return (
    <button className="np-card ly-preview" onClick={() => openNowPlaying('lyrics')}>
      <small>Lyrics</small>
      {synced ? (
        text.map((l, k) => (
          <span key={l.t} className={k === 0 && i >= 0 ? 'on' : ''}>
            {l.text}
          </span>
        ))
      ) : (
        <span>{(version.plain || '').split('\n').filter(Boolean).slice(0, 3).join('\n')}</span>
      )}
    </button>
  );
}
