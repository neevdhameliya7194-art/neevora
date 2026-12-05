// Neevora 2.0 controls: "Why this song?", Queue Doctor, the Data Saver page
// and the new Settings sections.
import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { Row, Segmented } from './MoreSettings.jsx';
import { useStore } from '../lib/store.js';
import { MOODS } from '../../core/moods.js';
import { FADES, settings } from '../state/settings.js';
import { player } from '../state/player.js';
import { library, toggleLike } from '../state/library.js';
import { hideArtist, hideSong, lessLike, mainArtist, moreLike } from '../state/signals.js';
import { doctor, examine, fix, undoFix } from '../state/queueDoctor.js';
import { askConfirm, toast, ui } from '../state/ui.js';
import { DEFAULT_SLOT_MOODS, SLOTS } from '../state/flow.js';
import { budgetBytes, dataUse, fmtBytes, measured, mobileUsed, net, refreshMeasured, resetDataUse } from '../state/network.js';
import { nativeEq, setLeveling, sound } from '../state/sound.js';
import { clearHistory, history } from '../state/history.js';
import { deleteCloudData, exportCloudData, markAllDirty, syncNow, syncState } from '../state/sync.js';
import { profile } from '../state/profile.js';
import { IS_ANDROID } from '../lib/server.js';
import { DiscoveryDial } from '../pages/Discover.jsx';

/* ---------------- Why this song? ---------------- */

export const openWhy = (track) => ui.set({ why: track });

export function WhySheet() {
  const t = useStore(ui, (s) => s.why);
  const liked = useStore(library, (s) => (t ? s.liked.some((x) => x.id === t.id) : false));
  useEffect(() => {
    if (!t) return;
    const onKey = (e) => e.key === 'Escape' && ui.set({ why: null });
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [t]);
  if (!t) return null;
  const close = () => ui.set({ why: null });
  const artist = mainArtist(t.artist);
  const act = (fn, msg) => () => {
    fn();
    toast(msg);
    close();
  };
  return (
    <div className="dialog" role="presentation" onClick={close}>
      <div className="dialog-card why-card" role="dialog" aria-modal="true" aria-labelledby="why-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn dialog-x" aria-label="Close" title="Close" onClick={close}>
          <Icon name="close" size={20} />
        </button>
        <div className="why-head">
          {t.artwork && <img src={t.artwork} alt="" />}
          <div>
            <h2 id="why-title">Why this song?</h2>
            <p className="muted small">
              {t.title} · {t.artist}
            </p>
          </div>
        </div>
        {t.why?.length ? (
          <ul className="why-list">
            {t.why.map((w) => (
              <li key={w.key + w.text}>
                <Icon name="check" size={16} /> {w.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">You picked this one yourself (or it came from a list you chose), so there's no recommendation behind it.</p>
        )}
        <p className="muted small">These are the signals Neevora's ranking actually used for this song, worked out on this device.</p>
        <div className="why-actions">
          <button className="btn" onClick={act(() => moreLike(t), `More like ${artist}`)}>
            <Icon name="plus" size={16} /> More like this
          </button>
          <button className="btn" onClick={act(() => lessLike(t), `Less like ${artist}`)}>
            <Icon name="volume-low" size={16} /> Less like this
          </button>
          <button className="btn" onClick={act(() => hideSong(t), "Neevora won't recommend this song")}>
            <Icon name="close" size={16} /> Don't recommend this song
          </button>
          {artist && (
            <button className="btn" onClick={act(() => hideArtist(t.artist), `Neevora won't recommend ${artist}`)}>
              <Icon name="close" size={16} /> Don't recommend {artist}
            </button>
          )}
          <button className="btn" onClick={act(() => toggleLike(t), liked ? 'Removed from Liked Songs' : 'Saved to Liked Songs')}>
            <Icon name={liked ? 'heart-fill' : 'heart'} size={16} /> {liked ? 'Remove from favourites' : 'Save to favourites'}
          </button>
        </div>
        <div className="dialog-actions">
          <button className="btn" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Queue Doctor ---------------- */

export function QueueDoctor() {
  const queue = useStore(player, (s) => s.queue);
  const index = useStore(player, (s) => s.index);
  const d = useStore(doctor);
  const [open, setOpen] = useState(false);
  const report = open ? examine() : null;
  void queue;
  void index;
  return (
    <div className="doctor">
      <div className="doctor-head">
        <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Icon name="check" size={16} /> Queue Doctor
        </button>
        {d.undo && (
          <button
            className="link-btn"
            onClick={() => toast(undoFix() ? 'Queue restored' : "Can't undo now: the song changed")}
          >
            Undo last tidy-up{d.last?.removed ? ` (${d.last.removed} removed)` : ''}
          </button>
        )}
      </div>
      {open && report && (
        <div className="doctor-report">
          {report.healthy ? (
            <p className="muted small">
              <Icon name="check" size={14} /> Your queue looks healthy: no duplicates, blocked or unplayable songs, and artists are spread out.
            </p>
          ) : (
            <>
              <ul>
                {report.issues.slice(0, 12).map((x) => (
                  <li key={x.index}>
                    <b>{x.track.title}</b> <span className="muted">· {x.text}</span>
                  </li>
                ))}
                {report.issues.length > 12 && <li className="muted">…and {report.issues.length - 12} more</li>}
                {report.runs > 0 && <li className="muted">One artist plays 3 or more times in a row ({report.runs}×): will be spread out</li>}
              </ul>
              <p className="muted small">Only the play queue changes. Saved playlists, Liked Songs, the song playing now and songs you added yourself aren't touched.</p>
              <button
                className="btn btn--accent"
                onClick={() => {
                  const r = fix(report);
                  toast(r.removed || r.moved ? `Queue tidied: ${r.removed} removed${r.moved ? ', artists spread out' : ''}` : 'Nothing to fix');
                  setOpen(false);
                }}
              >
                Fix {report.issues.length ? `${report.issues.length} song${report.issues.length === 1 ? '' : 's'}` : 'order'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Data Saver page ---------------- */

const BUDGETS = [0, 500, 1024, 2048, 5120, 10240];

export function DataSaver() {
  const s = useStore(settings);
  const n = useStore(net);
  const d = useStore(dataUse);
  const m = useStore(measured);
  useEffect(() => {
    refreshMeasured();
  }, []);
  const budget = budgetBytes();
  const used = mobileUsed();
  const monthName = new Date().toLocaleDateString(undefined, { month: 'long' });
  const sw = (name, label, invert) => (
    <label className="toggle" title={label}>
      <input type="checkbox" checked={invert ? !s[name] : !!s[name]} onChange={(e) => settings.set({ [name]: invert ? !e.target.checked : e.target.checked })} aria-label={label} />
      <span className="toggle-track" />
    </label>
  );
  return (
    <div className="page settings">
      <h1 className="page-title">Data Saver</h1>
      <p className="muted page-lead">
        Connection now: <b>{n.type === 'wifi' ? 'Wi-Fi' : n.type === 'cellular' ? 'Mobile data' : n.type === 'ethernet' ? 'Cable' : n.type === 'none' ? 'Offline' : 'Unknown'}</b>
        {n.type === 'unknown' ? ' (this browser doesn’t say; Wi-Fi-only can’t be enforced here)' : ''}
      </p>

      <section className="panel">
        <h2>This month ({monthName})</h2>
        <div className="data-meters">
          <div>
            <small>Measured</small>
            <b>{m.available ? fmtBytes((m.month === d.month ? m.mobile + m.wifi : 0) || 0) : '—'}</b>
            <span className="muted small">{m.available ? `Songs Android's player streamed: ${fmtBytes(m.mobile || 0)} on mobile data, ${fmtBytes(m.wifi || 0)} on Wi-Fi.` : 'Measured use needs the Android app.'}</span>
          </div>
          <div>
            <small>Estimated</small>
            <b>{fmtBytes(d.est.mobile + d.est.wifi)}</b>
            <span className="muted small">YouTube, previews and songs played in the page, from listening time: {fmtBytes(d.est.mobile)} on mobile data. YouTube chooses its own video quality, so this is a rough guide.</span>
          </div>
        </div>
        {budget > 0 && (
          <div className="budget">
            <span className="n2-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((used / budget) * 100))} aria-label="Mobile data budget used">
              <span style={{ width: Math.min(100, (used / budget) * 100) + '%', background: used >= budget ? '#e03131' : undefined }} />
            </span>
            <small>
              {fmtBytes(used)} of {fmtBytes(budget)} mobile data used · about {fmtBytes(Math.max(0, budget - used))} left
            </small>
          </div>
        )}
        <button
          className="link-btn"
          onClick={async () => {
            if (await askConfirm({ title: "Reset this month's numbers?", confirm: 'Reset' })) resetDataUse();
          }}
        >
          Reset this month
        </button>
      </section>

      <section className="panel">
        <h2>Controls</h2>
        <Row title="Wi-Fi only streaming" hint="On mobile data, only songs stored on this phone play. Songs that need the internet wait for Wi-Fi.">
          {sw('wifiOnly', 'Wi-Fi only streaming')}
        </Row>
        <Row title="Warn me on mobile data" hint="A short note the first time music streams on mobile data each session.">
          {sw('mobileWarn', 'Warn on mobile data')}
        </Row>
        <Row title="Monthly mobile-data budget" hint="Neevora warns at 80% and stops streaming on mobile data at 100% (Wi-Fi still works).">
          <Segmented label="Monthly budget" value={Number(s.dataBudgetMB) || 0} onChange={(v) => settings.set({ dataBudgetMB: v })} options={BUDGETS.map((v) => [v, v ? (v >= 1024 ? `${v / 1024} GB` : `${v} MB`) : 'None'])} />
        </Row>
        <Row title="Lighter browsing" hint="Smaller pictures, shorter search results, and Neevora doesn't look ahead for the next song's source.">
          {sw('liteData', 'Lighter browsing')}
        </Row>
        <Row title="Previews only" hint="30-second previews instead of full songs (Neevora's own and your songs still play in full). YouTube's video quality can't be lowered by Neevora.">
          {sw('dataSaver', 'Previews only')}
        </Row>
      </section>
    </div>
  );
}

/* ---------------- Settings: audio engine ---------------- */

export function AudioEngineSettings() {
  const s = useStore(settings);
  const leveling = useStore(sound, (x) => x.leveling);
  const nat = useStore(nativeEq, (x) => x.leveling);
  const custom = s.fade && !FADES.includes(s.fade);
  return (
    <>
      <Row
        wide
        title="Crossfade"
        hint={
          IS_ANDROID
            ? 'Songs from Audius, Community and this phone overlap smoothly. YouTube songs play in YouTube’s own player, which Neevora can’t mix, so they fade in and out instead.'
            : 'Songs gently fade in and out. YouTube’s player can’t be mixed with other songs.'
        }
      >
        <div className="chips">
          {FADES.map((v) => (
            <button key={v} className={'chip' + ((s.fade || 0) === v ? ' chip--on' : '')} onClick={() => settings.set({ fade: v })}>
              {v ? `${v} s` : 'Off'}
            </button>
          ))}
          <label className={'chip chip--input' + (custom ? ' chip--on' : '')}>
            Custom
            <input type="number" min="1" max="12" value={custom ? s.fade : ''} placeholder="1–12" onChange={(e) => settings.set({ fade: Math.max(0, Math.min(12, Math.round(Number(e.target.value) || 0))) })} aria-label="Custom crossfade seconds" />
          </label>
        </div>
      </Row>
      {IS_ANDROID && (
        <Row title="Gapless playback" hint="The next song is prepared while this one plays, so it starts with no gap, even with the screen off.">
          <label className="toggle">
            <input type="checkbox" checked={s.gapless !== false} onChange={(e) => settings.set({ gapless: e.target.checked })} aria-label="Gapless playback" />
            <span className="toggle-track" />
          </label>
        </Row>
      )}
      <Row
        title="Smart Volume Balance"
        hint={`Evens out loud and quiet songs with a gentle compressor and a limiter that prevents clipping. It works as songs play (no studio analysis) and never touches YouTube’s player.${IS_ANDROID && nat && !nat.supported ? ' This phone doesn’t support it for Android’s player.' : ''}`}
      >
        <label className="toggle">
          <input type="checkbox" checked={!!leveling} onChange={(e) => setLeveling(e.target.checked)} aria-label="Smart Volume Balance" />
          <span className="toggle-track" />
        </label>
      </Row>
      <Row title="Tidy queues automatically" hint="Queue Doctor removes duplicates, blocked and unplayable songs from queues Neevora makes (radios, mixes, Flow). Your own playlists are never changed.">
        <label className="toggle">
          <input type="checkbox" checked={s.doctorAuto !== false} onChange={(e) => settings.set({ doctorAuto: e.target.checked })} aria-label="Tidy queues automatically" />
          <span className="toggle-track" />
        </label>
      </Row>
      <Row title="Also remove remixes and live versions" hint="From queues Neevora makes, unless you add them yourself.">
        <label className="toggle">
          <input type="checkbox" checked={!!s.doctorRemixes} onChange={(e) => settings.set({ doctorRemixes: e.target.checked })} aria-label="Remove remixes" />
          <span className="toggle-track" />
        </label>
      </Row>
      <Row title="Data Saver" hint="Wi-Fi only, a monthly mobile-data budget, lighter browsing and what Neevora has used this month.">
        <a className="btn" href="#/data">
          Open
        </a>
      </Row>
    </>
  );
}

/* ---------------- Settings: Flow and the Discovery Dial ---------------- */

const SLOT_CHOICES = ['energetic', 'happy', 'focus', 'chill', 'romantic', 'party', 'devotional', 'nostalgic', 'travel', 'sad', 'sleep'];
export function FlowSettings() {
  const s = useStore(settings);
  const slots = { ...DEFAULT_SLOT_MOODS, ...(s.flowSlots || {}) };
  return (
    <>
      <Row wide title="Discovery Dial" hint="How adventurous Flow, Journeys and mood mixes are.">
        <DiscoveryDial />
      </Row>
      <Row title="Flow follows the time of day" hint="Your choice of mood for each part of the day. Off: Flow just follows your taste.">
        <label className="toggle">
          <input type="checkbox" checked={s.flowTime !== false} onChange={(e) => settings.set({ flowTime: e.target.checked })} aria-label="Flow follows the time of day" />
          <span className="toggle-track" />
        </label>
      </Row>
      {s.flowTime !== false &&
        SLOTS.map((slot) => (
          <Row key={slot.id} title={slot.name} hint={`${slot.from % 24}:00–${slot.to % 24}:00`}>
            <span className="select-wrap">
              <select className="select" value={slots[slot.id]} onChange={(e) => settings.set({ flowSlots: { ...slots, [slot.id]: e.target.value } })} aria-label={`${slot.name} mood`}>
                {SLOT_CHOICES.map((m) => (
                  <option key={m} value={m}>
                    {MOODS[m].name}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" size={16} />
            </span>
          </Row>
        ))}
    </>
  );
}

/* ---------------- Settings: privacy ---------------- */

export function PrivacySettings() {
  const s = useStore(settings);
  const count = useStore(history, (h) => Object.keys(h.songs).length);
  return (
    <>
      <Row title="Private listening" hint="While on, nothing you play is recorded: no history, no Recently played, no recommendations learning, and no plays sent to the cloud.">
        <label className="toggle">
          <input type="checkbox" checked={!!s.privateSession} onChange={(e) => settings.set({ privateSession: e.target.checked })} aria-label="Private listening" />
          <span className="toggle-track" />
        </label>
      </Row>
      <Row title="Hide vault songs on the lock screen" hint="Songs from your Private Vault show as “Private listening” in the notification and on the lock screen.">
        <label className="toggle">
          <input type="checkbox" checked={s.vaultHideLock !== false} onChange={(e) => settings.set({ vaultHideLock: e.target.checked })} aria-label="Hide vault songs on the lock screen" />
          <span className="toggle-track" />
        </label>
      </Row>
      <Row title="Delete Memory Lane history" hint={`${count} song${count === 1 ? '' : 's'} in the listening history on this device (Memory Lane and Flow use it).`}>
        <button
          className="btn btn--danger"
          onClick={async () => {
            if (await askConfirm({ title: 'Delete your listening history?', message: 'Memory Lane starts again from nothing. Liked songs and playlists stay.', confirm: 'Delete', danger: true })) {
              clearHistory();
              toast('Listening history deleted');
            }
          }}
        >
          Delete
        </button>
      </Row>
    </>
  );
}

/* ---------------- Settings: Neevora Anywhere ---------------- */

export function SyncSettings() {
  const on = useStore(settings, (s) => s.sync !== false);
  const st = useStore(syncState);
  const account = useStore(profile, (p) => p.account);
  if (!account) return <p className="muted small">Sign in to keep your playlists, likes and settings in step across your devices.</p>;
  return (
    <>
      <Row title="Neevora Anywhere" hint={`Keeps playlists, Liked Songs, hidden songs and artists, Flow and Discovery settings, favourite journeys, time capsules and where you are in a song in step on every device signed in as ${account.email}. Song audio, your Private Vault and listening history stay on each device.`}>
        <label className="toggle">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => {
              settings.set({ sync: e.target.checked });
              if (e.target.checked) {
                markAllDirty();
                syncNow();
              }
            }}
            aria-label="Neevora Anywhere sync"
          />
          <span className="toggle-track" />
        </label>
      </Row>
      {on && (
        <Row title="Sync now" hint={st.error ? st.error : st.last ? `Last synced ${new Date(st.last).toLocaleString()}` : 'Not synced yet'}>
          <button className="btn" disabled={st.busy} onClick={() => syncNow().then((ok) => toast(ok ? 'Synced' : syncState.get().error || "Couldn't sync"))}>
            <Icon name="refresh" size={16} /> {st.busy ? 'Syncing…' : 'Sync'}
          </button>
        </Row>
      )}
      <Row title="Download my synced data" hint="Everything Neevora Anywhere keeps for your account, as a file.">
        <button
          className="btn"
          onClick={async () => {
            try {
              const rows = await exportCloudData();
              const blob = new Blob([JSON.stringify({ app: 'neevora', kind: 'anywhere-export', exported: new Date().toISOString(), rows }, null, 2)], { type: 'application/json' });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = 'neevora-anywhere.json';
              a.click();
            } catch (e) {
              toast(e.message);
            }
          }}
        >
          <Icon name="download" size={16} /> Download
        </button>
      </Row>
      <Row title="Delete my synced data" hint="Removes it from the Neevora cloud. What's on this device stays.">
        <button
          className="btn btn--danger"
          onClick={async () => {
            if (!(await askConfirm({ title: 'Delete your synced data from the cloud?', message: 'Your other devices keep their own copies. Turn sync off first if you don’t want it sent again.', confirm: 'Delete', danger: true }))) return;
            try {
              await deleteCloudData();
              toast('Synced data deleted from the cloud');
            } catch (e) {
              toast(e.message);
            }
          }}
        >
          Delete
        </button>
      </Row>
    </>
  );
}
