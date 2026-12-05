// Mood mixes, regional mixes and mood commands (typed or spoken, in English,
// Hindi or Gujarati). Everything is worked out on this device: see
// core/moods.js (the words) and src/state/recommend.js (the ranking).
import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { Card, Shelf } from '../components/Card.jsx';
import { Empty, ErrorState, PageSkeleton, Spinner } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { go } from '../lib/router.js';
import { LANGS, MOODS, parseCommand } from '../../core/moods.js';
import { forYouMoods, moodMix, prefLangs, regionalMix } from '../state/recommend.js';
import { settings } from '../state/settings.js';
import { playList, playShuffled } from '../state/player.js';
import { addToPlaylist, createPlaylist } from '../state/library.js';
import { openMenu, toast } from '../state/ui.js';
import { Voice } from '../lib/nativeAudio.js';

// A promise-backed value for a page (kept while the key stays the same).
function usePromise(key, fn) {
  const [st, setSt] = useState({ key: null, data: null, error: null });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setSt({ key: null, data: null, error: null });
    fn().then(
      (data) => alive && setSt({ key, data, error: null }),
      (e) => alive && setSt({ key, data: null, error: e.message || 'Something went wrong' }),
    );
    return () => {
      alive = false;
    };
  }, [key, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...st, loading: st.key !== key && !st.error, retry: () => setN((x) => x + 1) };
}

const moodPath = (id, { lang, extra } = {}) => {
  const q = new URLSearchParams();
  if (lang) q.set('lang', lang);
  if (extra) q.set('q', extra);
  return '/mood/' + id + (q.toString() ? '?' + q : '');
};

export async function playMood(id, opts = {}) {
  try {
    const mix = await moodMix(id, opts);
    if (!mix.tracks.length) return toast('No songs found for that mood right now');
    playList(mix.tracks, 0, `mood:${id}:${opts.lang || ''}:${opts.extra || ''}`);
  } catch (e) {
    toast(e.message);
  }
}

function MoodCover({ name, color, sub }) {
  return (
    <div className="mood-cover" style={{ '--mood': color }}>
      <img className="mix-logo" src="/logo.png" alt="" />
      <b>{name}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}

function saveAsPlaylist(name, tracks) {
  const id = createPlaylist(name);
  for (const t of tracks) addToPlaylist(id, t);
  toast(`Saved "${name}" to Your Library`);
  go('/playlist/' + id);
}

/* ---------- A mood mix ---------- */
export function MoodPage({ moodId, query }) {
  const lang = LANGS[query.get('lang')] ? query.get('lang') : null;
  const extra = (query.get('q') || '').slice(0, 60);
  const autoplay = query.get('play') === '1';
  const langsKey = prefLangs().join(',');
  const m = MOODS[moodId];
  const key = `${moodId}|${lang}|${extra}|${langsKey}`;
  const { data, error, loading, retry } = usePromise(key, () => moodMix(moodId, { lang, extra }));
  const source = `mood:${moodId}:${lang || ''}:${extra}`;
  const played = useRef(false);
  useEffect(() => {
    if (autoplay && data?.tracks?.length && !played.current) {
      played.current = true;
      playList(data.tracks, 0, source);
    }
  }, [autoplay, data, source]);

  if (!m) return <Empty title="Unknown mood">Pick one on Home.</Empty>;
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} retry={retry} />;
  return (
    <div className="page">
      <Hero art={<MoodCover name={m.name} color={m.color} sub={lang ? LANGS[lang].native : null} />} kind="Mood mix" title={data.title} meta={<span>{data.description} · {data.tracks.length} songs</span>} />
      <ActionRow source={source} onPlay={() => playList(data.tracks, 0, source)} onShuffle={() => playShuffled(data.tracks, source)}>
        <button className="btn" onClick={() => saveAsPlaylist(data.title, data.tracks)}>
          <Icon name="plus" size={16} /> Save as playlist
        </button>
      </ActionRow>
      {!m.lang && !m.instrumental && (
        <div className="chips" role="group" aria-label="Language">
          {[null, ...Object.keys(LANGS).slice(0, 4)].map((l) => (
            <a key={l || 'mine'} className={'chip' + (lang === l ? ' on' : '')} href={'#' + moodPath(moodId, { lang: l, extra })}>
              {l ? LANGS[l].name : 'My languages'}
            </a>
          ))}
        </div>
      )}
      {data.tracks.length ? <TrackList tracks={data.tracks} source={source} /> : <Empty title="Nothing here yet">Try another language or mood.</Empty>}
    </div>
  );
}

/* ---------- A language's mix ---------- */
export function RegionalPage({ lang }) {
  const l = LANGS[lang];
  const { data, error, loading, retry } = usePromise('regional:' + lang, () => regionalMix(lang));
  const source = 'regional:' + lang;
  if (!l) return <Empty title="Unknown language" />;
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorState message={error} retry={retry} />;
  return (
    <div className="page">
      <Hero art={<MoodCover name={l.native} color="#0c8599" sub={l.name} />} kind="Regional mix" title={data.title} meta={<span>{data.description} · {data.tracks.length} songs</span>} />
      <ActionRow source={source} onPlay={() => playList(data.tracks, 0, source)} onShuffle={() => playShuffled(data.tracks, source)}>
        <button className="btn" onClick={() => saveAsPlaylist(data.title, data.tracks)}>
          <Icon name="plus" size={16} /> Save as playlist
        </button>
      </ActionRow>
      <TrackList tracks={data.tracks} source={source} />
    </div>
  );
}

/* ---------- Home: "What's your mood?" ---------- */

const EXAMPLES = ['sad songs', 'romantic punjabi', 'udaas gaane bajao', 'ગરબા વગાડો', 'मुझे खुश गाने सुनाओ', 'study music', 'arijit singh sad', 'ખુશ ગીતો'];

// Runs a typed or spoken command. Returns true when it was a mood.
export function runCommand(text, { play = true } = {}) {
  const c = parseCommand(text);
  if (!c) return false;
  go(moodPath(c.mood, { lang: c.lang, extra: c.extra }) + (play ? (c.lang || c.extra ? '&' : '?') + 'play=1' : ''));
  return true;
}

const SpeechAPI = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const VOICE_LANGS = [
  ['en-IN', 'English'],
  ['hi-IN', 'हिन्दी (Hindi)'],
  ['gu-IN', 'ગુજરાતી (Gujarati)'],
];

export function useVoice() {
  const [ok, setOk] = useState(Boolean(SpeechAPI) && !Voice);
  useEffect(() => {
    if (Voice) Voice.available().then((r) => setOk(Boolean(r.available))).catch(() => setOk(false));
  }, []);
  const listen = (lang, prompt = 'Say a mood') =>
    new Promise((resolve, reject) => {
      if (Voice) return Voice.listen({ lang, prompt }).then((r) => resolve(r.text || ''), reject);
      const rec = new SpeechAPI();
      rec.lang = lang;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => resolve(e.results?.[0]?.[0]?.transcript || '');
      rec.onerror = (e) => reject(new Error(e.error === 'not-allowed' ? 'Allow the microphone to speak a mood' : "Didn't catch that"));
      rec.onend = () => resolve('');
      rec.start();
    });
  return { ok, listen };
}

export function CommandBar() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [hint] = useState(() => EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]);
  const voice = useVoice();
  const submit = (value) => {
    const v = value.trim();
    if (!v) return;
    if (!runCommand(v)) go('/search?q=' + encodeURIComponent(v)); // not a mood: an ordinary search
  };
  const speak = (e) => {
    openMenu(
      e,
      VOICE_LANGS.map(([code, label]) => ({
        icon: 'mic',
        label: 'Speak in ' + label,
        onClick: async () => {
          setBusy(true);
          try {
            const said = await voice.listen(code);
            if (said) {
              setText(said);
              if (!runCommand(said)) toast(`Heard "${said}". Try a mood like "sad songs" or "ખુશ ગીતો".`);
            }
          } catch (err) {
            toast(err.message || "Speech isn't available right now");
          } finally {
            setBusy(false);
          }
        },
      })),
    );
  };
  return (
    <form
      className="command-bar"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit(text);
      }}
    >
      <Icon name="wave" size={20} />
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={`What's your mood? Try "${hint}"`}
        aria-label="Type a mood in English, Hindi or Gujarati"
        enterKeyHint="go"
        maxLength={120}
      />
      {voice.ok && (
        <button type="button" className="icon-btn" aria-label="Speak a mood" title="Speak a mood" onClick={speak} disabled={busy}>
          {busy ? <Spinner size={18} /> : <Icon name="mic" size={20} />}
        </button>
      )}
      <button type="submit" className="btn btn--accent" disabled={!text.trim()}>
        Play
      </button>
    </form>
  );
}

export function MoodShelf() {
  useStore(settings, (s) => s.langs); // re-rank when languages change
  const moods = forYouMoods().slice(0, 10);
  return (
    <Shelf
      title="Mood mixes for you"
      action={
        <a className="link-btn" href="#/settings?at=recommend" title="Change your music languages">
          {prefLangs().map((l) => LANGS[l].name).join(', ')}
        </a>
      }
    >
      {moods.map((id) => (
        <Card key={id} to={moodPath(id)} title={MOODS[id].name} subtitle="Mood mix" cover={<MoodCover name={MOODS[id].name} color={MOODS[id].color} />} onPlay={() => playMood(id)} />
      ))}
    </Shelf>
  );
}

const REGIONAL = ['gujarati', 'hindi', 'punjabi', 'marathi', 'tamil', 'telugu', 'bengali', 'malayalam', 'kannada', 'bhojpuri', 'rajasthani'];
export function RegionalShelf() {
  const country = useStore(settings, (s) => s.country);
  if (country !== 'in') return null;
  const mine = prefLangs();
  const order = [...mine.filter((l) => REGIONAL.includes(l)), ...REGIONAL.filter((l) => !mine.includes(l))];
  return (
    <Shelf title="Music from your region">
      {order.map((l) => (
        <Card key={l} to={'/regional/' + l} title={LANGS[l].name} subtitle={LANGS[l].native} cover={<MoodCover name={LANGS[l].native} color="#0c8599" sub={LANGS[l].name} />} onPlay={() => regionalMix(l).then((m) => playList(m.tracks, 0, 'regional:' + l), (e) => toast(e.message))} />
      ))}
    </Shelf>
  );
}
