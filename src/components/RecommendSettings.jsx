// Settings → Recommendations: music languages, Never Repeat, and the songs,
// artists and genres Neevora skips.
import Icon from './Icon.jsx';
import { Row, Segmented } from './MoreSettings.jsx';
import { useStore } from '../lib/store.js';
import { settings } from '../state/settings.js';
import { LANGS } from '../../core/moods.js';
import { prefLangs } from '../state/recommend.js';
import { resetLearning, signals, toggleGenre, unhideArtist, unhideSong } from '../state/signals.js';
import { askConfirm, toast } from '../state/ui.js';

// Catalog genre names (as Apple's catalog and Audius label them).
const GENRES = ['Bollywood', 'Punjabi', 'Devotional & Spiritual', 'Hip-Hop/Rap', 'Rock', 'Metal', 'Electronic', 'Dance', 'Pop', 'Classical', 'Ghazals', 'Sufi', 'Country', 'Christian', "Children's Music", 'Instrumental', 'Lo-Fi', 'K-Pop'];

export default function RecommendSettings() {
  const s = useStore(settings);
  const hidden = useStore(signals, (x) => x.hidden);
  const learned = useStore(signals, (x) => Object.keys(x.heard).length + Object.keys(x.skips).length);
  const langs = prefLangs();
  const toggleLang = (l) => {
    const now = langs.includes(l) ? langs.filter((x) => x !== l) : [...langs, l];
    if (!now.length) return toast('Keep at least one language');
    settings.set({ langs: now });
  };

  return (
    <>
      <p className="muted small">
        Mood mixes, regional mixes and autoplay are put together on this device from what you play, like and skip. No AI service is used and nothing about this
        leaves your device.
      </p>
      <Row title="Music languages" hint="Mood mixes mostly use these. Type a mood with a language (“sad gujarati”) to ask for another one." wide>
        <div className="chips" role="group" aria-label="Music languages">
          {Object.entries(LANGS).map(([id, l]) => (
            <button key={id} type="button" className={'chip' + (langs.includes(id) ? ' on' : '')} aria-pressed={langs.includes(id)} onClick={() => toggleLang(id)}>
              {l.name}
              {l.native !== l.name && <small> {l.native}</small>}
            </button>
          ))}
        </div>
      </Row>

      <Row title="Never Repeat" hint="Radios, mixes, charts and autoplay skip songs you've heard recently. Your own playlists, albums and liked songs play as they are.">
        <label className="toggle" title="Never Repeat">
          <input type="checkbox" checked={Boolean(s.neverRepeat)} onChange={(e) => settings.set({ neverRepeat: e.target.checked })} aria-label="Never Repeat" />
          <span className="toggle-track" />
        </label>
      </Row>
      {s.neverRepeat && (
        <Row title="Skip songs heard in the last">
          <Segmented
            label="Never Repeat window"
            value={s.neverRepeatDays || 30}
            onChange={(v) => settings.set({ neverRepeatDays: v })}
            options={[
              [7, '7 days'],
              [30, '30 days'],
              [90, '90 days'],
            ]}
          />
        </Row>
      )}

      <Row title="Skip these genres" hint="Songs in these genres are skipped and left out of mixes." wide>
        <div className="chips" role="group" aria-label="Genres to skip">
          {GENRES.map((g) => {
            const on = hidden.genres.some((x) => x.toLowerCase() === g.toLowerCase());
            return (
              <button key={g} type="button" className={'chip chip--skip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggleGenre(g)}>
                {on && <Icon name="close" size={12} />} {g}
              </button>
            );
          })}
        </div>
      </Row>

      <Row title="Hidden artists" hint={hidden.artists.length ? 'Tap one to play their songs again.' : 'None. Use a song’s ⋯ menu → Don’t play [artist].'} wide>
        <div className="chips">
          {hidden.artists.map((a) => (
            <button key={a} type="button" className="chip chip--skip on" onClick={() => (unhideArtist(a), toast(`${a} can play again`))}>
              <Icon name="close" size={12} /> {a}
            </button>
          ))}
        </div>
      </Row>

      <Row title="Hidden songs" hint={hidden.songs.length ? 'Tap one to play it again.' : 'None. Use a song’s ⋯ menu → Don’t play this song.'} wide>
        <div className="chips">
          {hidden.songs.slice(0, 60).map((t) => (
            <button key={t.id} type="button" className="chip chip--skip on" onClick={() => (unhideSong(t.id), toast(`"${t.title}" can play again`))}>
              <Icon name="close" size={12} /> {t.title}
              <small> · {String(t.artist || '').split(/,|&/)[0]}</small>
            </button>
          ))}
        </div>
      </Row>

      <Row title="Forget what Neevora learned" hint={`Clears the songs you've heard and skipped (${learned} remembered on this device). Hidden songs and artists stay hidden.`}>
        <button
          className="btn"
          disabled={!learned}
          onClick={async () => {
            if (await askConfirm({ title: 'Start fresh?', message: 'Recommendations forget what you have played and skipped on this device.', confirm: 'Forget' })) {
              resetLearning();
              toast('Recommendations start fresh');
            }
          }}
        >
          Forget
        </button>
      </Row>
    </>
  );
}
