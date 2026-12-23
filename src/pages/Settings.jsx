import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import BackgroundPicker from '../components/BackgroundPicker.jsx';
import Feedback from '../components/Feedback.jsx';
import AppUpdates from '../components/AppUpdates.jsx';
import { LookSettings, PlaybackSettings, Shortcuts, SoundSettings } from '../components/MoreSettings.jsx';
import { useStore } from '../lib/store.js';
import { COUNTRIES, DEFAULT_ZOOM, ZOOMS, config, settings } from '../state/settings.js';
import { exportLibrary, importLibrary, library } from '../state/library.js';
import { toast } from '../state/ui.js';
import RecommendSettings from '../components/RecommendSettings.jsx';
import { Segmented } from '../components/MoreSettings.jsx';
import { perf, remeasure } from '../lib/perf.js';
import { findFeatures } from '../lib/features.js';
import { AudioEngineSettings, FlowSettings, PrivacySettings, SyncSettings } from '../components/Smart.jsx';

function Row({ title, hint, children }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <span className="set-title">{title}</span>
        {hint && <span className="set-hint">{hint}</span>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function Switch({ name, label }) {
  const on = useStore(settings, (s) => s[name]);
  return (
    <label className="toggle" title={label}>
      <input type="checkbox" checked={on} onChange={(e) => settings.set({ [name]: e.target.checked })} aria-label={label} />
      <span className="toggle-track" />
    </label>
  );
}

// New release alerts (state/releases.js): on unless switched off.
function ReleaseAlertsRow() {
  const on = useStore(settings, (s) => s.releaseAlerts !== false);
  return (
    <Row title="New release alerts" hint="A notification and a Home shelf when artists you play a lot put out new songs or albums.">
      <label className="toggle" title="New release alerts">
        <input type="checkbox" checked={on} onChange={(e) => settings.set({ releaseAlerts: e.target.checked })} aria-label="New release alerts" />
        <span className="toggle-track" />
      </label>
    </Row>
  );
}

function Choice({ value, onChange, options, label }) {
  return (
    <span className="select-wrap">
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <Icon name="chevron-down" size={16} />
    </span>
  );
}

function FullSongsHelp({ youtube }) {
  if (youtube) return null;
  return (
    <ol className="steps">
      <li>
        Open <b>console.cloud.google.com</b> and sign in.
      </li>
      <li>Create a project, then enable <b>YouTube Data API v3</b> under APIs &amp; Services → Library.</li>
      <li>
        Under <b>Credentials</b>, create an <b>API key</b> restricted to YouTube Data API v3.
      </li>
      <li>
        Paste it into the <code>.env</code> file after <code>YOUTUBE_API_KEY=</code> and restart Neevora.
      </li>
    </ol>
  );
}

// Graphics: High (every effect, the default), Low (for older and low-memory
// phones), or Auto (Low when this device seems slow).
function GraphicsRow() {
  const effects = useStore(settings, (st) => st.effects || 'full');
  const p = useStore(perf);
  const hint =
    effects === 'auto'
      ? p.auto
        ? `Auto chose Low because ${p.auto}. Low keeps simple animations and skips glass blur and the moving background, so everything stays smooth.`
        : 'Auto chose High for this device. If Neevora ever feels slow, pick Low.'
      : effects === 'lite'
        ? 'Low: simple animations, no glass blur or moving background. Best for older phones and phones with about 2 GB of memory.'
        : 'High: smooth animations, frosted glass and moving light everywhere. While a YouTube song plays on a phone, the glass turns solid for a moment so the music never stutters.';
  return (
    <Row title="Graphics" hint={hint}>
      <Segmented
        label="Graphics"
        value={effects}
        onChange={(v) => {
          settings.set({ effects: v });
          if (v === 'auto') remeasure();
        }}
        options={[
          ['full', 'High'],
          ['lite', 'Low'],
          ['auto', 'Auto'],
        ]}
      />
    </Row>
  );
}

// The sections, for the jump bar (in the order they come on the page).
const SECTIONS = [
  ['graphics', 'Graphics'],
  ['features', 'Features'],
  ['updates', 'Updates'],
  ['background', 'Background'],
  ['sound', 'Sound'],
  ['playback', 'Playback'],
  ['recommend', 'For you'],
  ['sync', 'Sync'],
  ['quality', 'Streaming'],
  ['library', 'Library'],
  ['display', 'Display'],
  ['feedback', 'Feedback'],
  ['privacy', 'Privacy'],
];

// Discover features: every feature, one tap away.
function FeatureGrid({ query }) {
  const [all, setAll] = useState(false);
  const list = findFeatures(query);
  if (query && !list.length) return null;
  const shown = query || all ? list : list.slice(0, 8);
  return (
    <section className="panel" id="features">
      <h2>{query ? 'Features' : 'Discover features'}</h2>
      {!query && <p className="muted small">Everything Neevora can do. Tap one to go there.</p>}
      <div className="feature-grid">
        {shown.map((f) => (
          <a key={f.id} className="feature-tile" href={f.href}>
            <span className="feature-icon">
              <Icon name={f.icon} size={20} />
            </span>
            <span>
              <b>{f.title}</b>
              <small>{f.desc}</small>
            </span>
          </a>
        ))}
      </div>
      {!query && list.length > 8 && (
        <button className="btn feature-more" onClick={() => setAll((x) => !x)}>
          {all ? 'Show fewer' : `Show all ${list.length} features`}
        </button>
      )}
    </section>
  );
}

// Settings search: hides the sections and rows that don't match.
function useSettingsFilter(query) {
  useEffect(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const panels = document.querySelectorAll('.settings .panel[data-search]');
    const has = (text) => words.every((w) => text.toLowerCase().includes(w));
    let shown = 0;
    for (const p of panels) {
      const rows = p.querySelectorAll('.set-row');
      if (!words.length) {
        p.hidden = false;
        rows.forEach((r) => (r.hidden = false));
        continue;
      }
      const whole = has((p.querySelector('h2')?.textContent || '') + ' ' + p.dataset.search);
      let any = whole;
      rows.forEach((r) => {
        const ok = whole || has(r.textContent);
        r.hidden = !ok;
        any = any || ok;
      });
      if (!rows.length) any = any || has(p.textContent);
      p.hidden = !any;
      if (any) shown++;
    }
    const none = document.querySelector('.settings-none');
    if (none) none.hidden = !words.length || shown > 0 || findFeatures(query).length > 0;
  }, [query]);
}

const calm = () => document.documentElement.classList.contains('no-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;

// Which section is on screen, marked in the jump bar (which scrolls to show it).
function useSectionInView(on) {
  const bar = useRef(null);
  const [here, setHere] = useState(SECTIONS[0][0]);
  useEffect(() => {
    const main = document.querySelector('.main');
    const topbar = document.querySelector('.topbar');
    if (!on || !main || !topbar) return;
    // The jump bar stops just under the top bar (taller on phones with a notch).
    const measure = new ResizeObserver(() => main.style.setProperty('--topbar-h', topbar.offsetHeight + 'px'));
    measure.observe(topbar);
    let frame = 0;
    const look = () => {
      frame = 0;
      const under = topbar.getBoundingClientRect().bottom;
      const dock = bar.current?.parentElement;
      dock?.toggleAttribute('data-stuck', dock.getBoundingClientRect().top <= under + 1);
      const line = under + 90;
      const found = SECTIONS.map(([id]) => [id, document.getElementById(id)?.getBoundingClientRect()]).filter(([, r]) => r?.height);
      if (!found.length) return;
      // At the very end the last sections are too short to reach the top.
      const end = main.scrollTop > 0 && main.scrollTop + main.clientHeight >= main.scrollHeight - 4;
      const above = found.filter(([, r]) => r.top <= line).sort((a, b) => b[1].top - a[1].top);
      const last = found.slice().sort((a, b) => b[1].top - a[1].top)[0];
      setHere((end ? last : above[0] || found[0])[0]);
    };
    const onScroll = () => (frame ||= requestAnimationFrame(look));
    look();
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      measure.disconnect();
      main.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [on]);
  useEffect(() => {
    // Once the page settles: moving the bar earlier would cut the page's own smooth scroll short.
    const t = setTimeout(() => {
      const chip = bar.current?.querySelector(`[data-id="${here}"]`);
      if (chip) bar.current.scrollTo({ left: chip.offsetLeft - bar.current.clientWidth / 2 + chip.offsetWidth / 2, behavior: calm() ? 'auto' : 'smooth' });
    }, 260);
    return () => clearTimeout(t);
  }, [here, on]);
  return [bar, here];
}

export default function Settings() {
  const s = useStore(settings);
  const youtube = useStore(config, (c) => c.youtube);
  const liked = useStore(library, (l) => l.liked.length);
  const playlists = useStore(library, (l) => l.playlists.length);
  const restoreInput = useRef(null);
  const [query, setQuery] = useState('');
  useSettingsFilter(query);
  // Opened from a link to one section (e.g. #/settings?at=recommend): scroll to it.
  useEffect(() => {
    const at = new URLSearchParams(location.hash.split('?')[1] || '').get('at');
    if (at) setTimeout(() => document.getElementById(at)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150);
  }, []);

  const jump = (id) => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  const [bar, here] = useSectionInView(!query);
  return (
    <div className="page settings">
      <h1 className="page-title">Settings</h1>

      <div className="settings-search">
        <Icon name="search" size={18} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search settings and features" aria-label="Search settings and features" type="search" />
        {query && (
          <button className="icon-btn" aria-label="Clear search" onClick={() => setQuery('')}>
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      {!query && (
        <div className="settings-jump-dock">
          <nav className="settings-jump" aria-label="Settings sections" ref={bar}>
            {SECTIONS.map(([id, label]) => (
              <button key={id} data-id={id} className={'chip' + (here === id ? ' here' : '')} aria-current={here === id || undefined} onClick={() => jump(id)}>
                {label}
              </button>
            ))}
          </nav>
        </div>
      )}
      <p className="muted settings-none" hidden>
        Nothing matches “{query}”. Try another word, like “sleep”, “lyrics” or “offline”.
      </p>

      <section className="panel" id="graphics" data-search="graphics effects animation smooth fast slow high low performance lag">
        <h2>Graphics</h2>
        <GraphicsRow />
        <Row title="Animations" hint="Page transitions, tilting cards and other motion.">
          <Switch name="animations" label="Animations" />
        </Row>
      </section>

      <FeatureGrid query={query} />

      <AppUpdates />

      <section className="panel" id="background" data-search="background wallpaper cover photo scene theme">
        <h2>Background</h2>
        <p className="muted small">Choose what you see behind Neevora. Your photo stays on this device.</p>
        <BackgroundPicker />
      </section>

      <section className="panel" id="sound" data-search="sound equalizer eq bass audio">
        <h2>Sound &amp; equalizer</h2>
        <SoundSettings />
      </section>

      <section className="panel" id="playback" data-search="playback autoplay crossfade speed sleep timer gapless">
        <h2>Playback</h2>
        <Row title="Autoplay" hint="When your queue ends, Neevora keeps playing more from the same artist, leaving out songs you hide or keep skipping.">
          <Switch name="autoplay" label="Autoplay" />
        </Row>
        <PlaybackSettings />
      </section>

      <section className="panel" id="audio" data-search="audio engine background play">
        <h2>Audio engine</h2>
        <AudioEngineSettings />
      </section>

      <section className="panel" id="recommend" data-search="recommendations for you flow discovery hidden songs artists new release alerts notifications">
        <h2>Recommendations</h2>
        <ReleaseAlertsRow />
        <FlowSettings />
        <RecommendSettings />
      </section>

      <section className="panel" id="sync" data-search="sync anywhere devices account cloud backup">
        <h2>Neevora Anywhere</h2>
        <SyncSettings />
      </section>

      <section className="panel" id="quality" data-search="audio quality streaming data saver youtube full songs preview">
        <h2>Streaming &amp; quality</h2>
        <Row
          title="Streaming"
          hint={
            !youtube
              ? 'Full songs are off until you add a YouTube key (steps below).'
              : s.dataSaver
                ? 'Data saver plays 30-second previews only: very little data, and no YouTube quota.'
                : 'Full-length songs, streamed by YouTube in the best quality for your connection.'
          }
        >
          <Choice
            label="Streaming"
            value={s.dataSaver ? 'saver' : 'full'}
            onChange={(v) => {
              settings.set({ dataSaver: v === 'saver' });
              toast(v === 'saver' ? 'Data saver on: next songs play as previews' : 'Full songs on');
            }}
            options={[
              ['full', 'Full songs'],
              ['saver', 'Data saver'],
            ]}
          />
        </Row>
        <div className={'status ' + (youtube ? 'status--on' : 'status--off')}>
          <Icon name={youtube ? 'check' : 'wave'} size={16} />
          {youtube ? 'YouTube key connected' : 'No YouTube key yet: playing previews'}
        </div>
        <FullSongsHelp youtube={youtube} />
      </section>

      <section className="panel" id="library" data-search="library backup import export compact">
        <h2>Your Library</h2>
        <Row title="Use compact library layout" hint="Smaller rows and no cover art in the side list.">
          <Switch name="compact" label="Compact library layout" />
        </Row>
        <Row title="Back up your library" hint={`Save your ${liked} liked songs and ${playlists} playlists to a file.`}>
          <button
            className="btn"
            onClick={() => {
              const n = exportLibrary();
              toast(`Saved ${n.liked} songs and ${n.playlists} playlists`);
            }}
          >
            <Icon name="download" size={16} /> Back up
          </button>
        </Row>
        <Row title="Import library" hint="Add songs and playlists from a Neevora backup, for example from another device.">
          <button className="btn" onClick={() => restoreInput.current?.click()}>
            Import library
          </button>
          <input
            ref={restoreInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                const n = await importLibrary(file);
                toast(`Added ${n.liked} songs and ${n.playlists} playlists`);
              } catch (err) {
                toast(err.message);
              }
            }}
          />
        </Row>
      </section>

      <section className="panel" id="display" data-search="display zoom size accent colour lyrics size popup">
        <h2>Display</h2>
        <Row title="Show the now-playing panel on click of play" hint="Opens the player view whenever you start a song.">
          <Switch name="npOnPlay" label="Show now playing on play" />
        </Row>
        <Row title="Show a pop-up when the song changes" hint="A small card appears when the next song starts and the player view is hidden.">
          <Switch name="songPopup" label="Song change pop-up" />
        </Row>
        <Row title="Zoom level" hint="Make everything in Neevora bigger or smaller.">
          <Choice
            label="Zoom level"
            value={String(s.zoom)}
            onChange={(v) => settings.set({ zoom: Number(v) })}
            options={ZOOMS.map((z) => [String(z), `${Math.round(z * 100)}%${z === DEFAULT_ZOOM ? ' (default)' : ''}`])}
          />
        </Row>
        <LookSettings />
      </section>

      <section className="panel" id="keys" data-search="keyboard shortcuts keys">
        <h2>Keyboard shortcuts</h2>
        <Shortcuts />
      </section>

      <section className="panel" id="region" data-search="region country charts language">
        <h2>Region</h2>
        <Row title="Charts and catalog" hint="Sets the charts on Home and the music catalog used for search.">
          <Choice
            label="Region"
            value={s.country}
            onChange={(v) => {
              settings.set({ country: v });
              toast('Region updated');
            }}
            options={COUNTRIES}
          />
        </Row>
      </section>

      <section className="panel" id="feedback" data-search="feedback bug report idea help contact">
        <h2>Feedback</h2>
        <p className="muted small">Found a problem or have an idea? Tell us how to make Neevora better.</p>
        <Feedback />
      </section>

      <section className="panel" id="privacy" data-search="privacy private history clear data delete">
        <h2>Privacy</h2>
        <PrivacySettings />
        <Row title="Clear listening history" hint="Removes recently played songs and recent searches. Liked songs and playlists stay.">
          <button
            className="btn btn--danger"
            onClick={() => {
              if (confirm('Clear listening history and recent searches?')) {
                library.set({ recent: [], searches: [] });
                toast('History cleared');
              }
            }}
          >
            Clear
          </button>
        </Row>
      </section>

      <section className="panel" id="about" data-search="about neevora info">
        <h2>About Neevora</h2>
        <p className="muted small">
          Song information, artwork, charts and previews come from Apple's public iTunes catalog. Full-length playback uses YouTube's
          official embedded player. Neevora doesn't store or download music, and your library stays in this browser.
        </p>
      </section>
    </div>
  );
}
