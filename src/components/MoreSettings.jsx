import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { useStore } from '../lib/store.js';
import GlidePill from './GlidePill.jsx';
import { ACCENTS, SPEEDS, config, settings } from '../state/settings.js';
import { BANDS, PRESETS, choosePreset, isFlat, nativeEq, setBand, setBassBoost, sound } from '../state/sound.js';
import { IS_ANDROID as IS_NATIVE } from '../lib/server.js'; // Android's own equalizer
import { player, setSleepTimer } from '../state/player.js';
import { toast } from '../state/ui.js';

export function Row({ title, hint, children, wide }) {
  return (
    <div className={'set-row' + (wide ? ' set-row--wide' : '')}>
      <div className="set-text">
        <span className="set-title">{title}</span>
        {hint && <span className="set-hint">{hint}</span>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

// A row of buttons where one is chosen.
export function Segmented({ value, options, onChange, label }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      <GlidePill />
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

const hz = (f) => (f >= 1000 ? `${f / 1000}k` : String(f));

/* ---------------- Sound: equalizer + bass boost ---------------- */
export function SoundSettings() {
  const s = useStore(sound);
  const mode = useStore(player, (p) => p.mode);
  const youtube = useStore(config, (c) => c.youtube);
  const dataSaver = useStore(settings, (x) => x.dataSaver);
  const fullSongs = youtube && !dataSaver;
  const eq = useStore(nativeEq);
  const isYouTube = mode === 'yt';

  return (
    <>
      <div className={'eq-note' + (isYouTube || (fullSongs && !IS_NATIVE) ? '' : ' eq-note--ok')}>
        <Icon name={isYouTube ? 'wave' : 'check'} size={16} />
        <span>
          {IS_NATIVE ? (
            <>
              Works on Audius songs, songs on this phone, your songs, Community songs and previews
              {eq.equalizer === false ? ' (this phone has no built-in equalizer, so only previews and your songs are shaped)' : ", using Android's own equalizer"}
              {eq.bassBoost === false && eq.equalizer !== false ? '; bass boost is done by the equalizer on this phone' : ''}. Songs from YouTube play in
              YouTube's own player, and no app can change its sound.
            </>
          ) : fullSongs ? (
            <>
              The equalizer shapes the sound Neevora plays itself: Audius songs, your songs, previews and <b>Data saver</b> mode. Songs from YouTube play inside
              YouTube's own player, and browsers don't let any website change its sound.
            </>
          ) : (
            <>The equalizer is active on everything you play right now.</>
          )}
        </span>
      </div>

      <Row title="Preset" hint="A starting point. Moving any slider below makes it your own.">
        <span className="select-wrap">
          <select className="select" value={s.preset} onChange={(e) => choosePreset(e.target.value)} aria-label="Equalizer preset">
            {s.preset === 'custom' && <option value="custom">Custom</option>}
            {Object.entries(PRESETS).map(([id, p]) => (
              <option key={id} value={id}>
                {p.name}
              </option>
            ))}
          </select>
          <Icon name="chevron-down" size={16} />
        </span>
      </Row>

      <Row title="Bass boost" hint={s.bassBoost ? `+${s.bassBoost} dB of extra low end` : 'Off'}>
        <input
          type="range"
          className="range set-range"
          min={0}
          max={12}
          step={1}
          value={s.bassBoost}
          style={{ '--p': (s.bassBoost / 12) * 100 + '%' }}
          onChange={(e) => setBassBoost(Number(e.target.value))}
          aria-label="Bass boost"
        />
      </Row>

      <div className="eq" role="group" aria-label="Equalizer">
        {BANDS.map((f, i) => (
          <label key={f} className="eq-band">
            <span className="eq-db">{s.gains[i] > 0 ? '+' : ''}{s.gains[i]}</span>
            <input
              type="range"
              className="eq-slider"
              min={-12}
              max={12}
              step={1}
              value={s.gains[i]}
              onChange={(e) => setBand(i, Number(e.target.value))}
              aria-label={`${hz(f)}Hz`}
              style={{ '--p': ((s.gains[i] + 12) / 24) * 100 + '%' }}
            />
            <span className="eq-hz">{hz(f)}</span>
          </label>
        ))}
      </div>
      <div className="eq-actions">
        <button className="btn" disabled={isFlat(s)} onClick={() => (choosePreset('flat'), setBassBoost(0), toast('Equalizer reset'))}>
          Reset
        </button>
        {(mode === 'preview' || mode === 'own') && !isFlat(s) && <span className="muted small">Listening with your sound settings now.</span>}
      </div>
    </>
  );
}

/* ---------------- Playback ---------------- */
function SleepTimer() {
  const sleepAt = useStore(player, (p) => p.sleepAt);
  const [, tick] = useState(0);
  useEffect(() => {
    if (typeof sleepAt !== 'number') return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [sleepAt]);
  const left = typeof sleepAt === 'number' ? Math.max(0, sleepAt - Date.now()) : 0;
  const label =
    sleepAt === 'end' ? 'Stops when this song ends' : left ? `Stops in ${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` : 'Off';

  return (
    <Row title="Sleep timer" hint={label}>
      <span className="select-wrap">
        <select
          className="select"
          value=""
          onChange={(e) => {
            const v = e.target.value;
            setSleepTimer(v === 'end' ? 'end' : Number(v) || null);
            toast(v === '0' ? 'Sleep timer off' : v === 'end' ? 'Music stops after this song' : `Music stops in ${v} minutes`);
          }}
          aria-label="Set sleep timer"
        >
          <option value="" disabled>
            {sleepAt ? 'Change…' : 'Set timer…'}
          </option>
          <option value="5">5 minutes</option>
          <option value="15">15 minutes</option>
          <option value="30">30 minutes</option>
          <option value="45">45 minutes</option>
          <option value="60">1 hour</option>
          <option value="end">End of this song</option>
          {sleepAt && <option value="0">Turn off</option>}
        </select>
        <Icon name="chevron-down" size={16} />
      </span>
    </Row>
  );
}

export function PlaybackSettings() {
  const s = useStore(settings);
  return (
    <>
      <Row title="Playback speed" hint="Works on every song, including full songs. Voices keep their normal pitch.">
        <Segmented label="Playback speed" value={s.speed || 1} onChange={(v) => settings.set({ speed: v })} options={SPEEDS.map((v) => [v, `${v}×`])} />
      </Row>
      <SleepTimer />
      <Row title="Skip explicit songs" hint="Songs marked E are skipped automatically.">
        <label className="toggle">
          <input type="checkbox" checked={!!s.noExplicit} onChange={(e) => settings.set({ noExplicit: e.target.checked })} aria-label="Skip explicit songs" />
          <span className="toggle-track" />
        </label>
      </Row>
      <Row title="When a full song plays, show" hint="Neevora looks for this kind of YouTube upload first. Songs already played keep their match.">
        <Segmented
          label="Full songs show"
          value={s.videoPref || 'art'}
          onChange={(v) => settings.set({ videoPref: v })}
          options={[
            ['art', 'Cover art'],
            ['video', 'Music video'],
          ]}
        />
      </Row>
    </>
  );
}

/* ---------------- Look ---------------- */
export function LookSettings() {
  const s = useStore(settings);
  return (
    <>
      <Row title="Accent colour" hint="Buttons, highlights and the playing song.">
        <div className="swatches" role="radiogroup" aria-label="Accent colour">
          {Object.entries(ACCENTS).map(([id, a]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={(s.accent || 'violet') === id}
              aria-label={a.name}
              className={'swatch' + ((s.accent || 'violet') === id ? ' on' : '')}
              style={{ background: `linear-gradient(135deg, ${a.colors[0]}, ${a.colors[3]})` }}
              onClick={() => settings.set({ accent: id })}
            >
              {(s.accent || 'violet') === id && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      </Row>
      <Row title="Lyrics text size">
        <Segmented
          label="Lyrics text size"
          value={s.lyricsSize || 'm'}
          onChange={(v) => settings.set({ lyricsSize: v })}
          options={[
            ['s', 'Small'],
            ['m', 'Medium'],
            ['l', 'Large'],
            ['xl', 'Huge'],
          ]}
        />
      </Row>
      <Row title="Spinning record" hint="The song's cover spins in the player while music plays.">
        <label className="toggle">
          <input type="checkbox" checked={s.spin !== false} onChange={(e) => settings.set({ spin: e.target.checked })} aria-label="Spinning record" />
          <span className="toggle-track" />
        </label>
      </Row>
    </>
  );
}

export function Shortcuts() {
  const keys = [
    ['Space', 'Play / pause'],
    ['F', 'Full screen on / off'],
    ['Esc', 'Leave full screen'],
  ];
  return (
    <div className="shortcuts">
      {keys.map(([k, what]) => (
        <div key={k} className="shortcut">
          <kbd>{k}</kbd>
          <span>{what}</span>
        </div>
      ))}
    </div>
  );
}
