// Downloads and Wake up to music.
import { useEffect, useMemo, useState } from 'react';
import { registerPlugin } from '@capacitor/core';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { ActionRow } from '../components/Hero.jsx';
import { Empty, Spinner } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { IS_ANDROID } from '../lib/server.js';
import { nativeItem } from '../lib/nativeSongs.js';
import { downloadedTracks, downloads, removeAllDownloads } from '../state/downloads.js';
import { library } from '../state/library.js';
import { history } from '../state/history.js';
import { playList, playShuffled } from '../state/player.js';
import { askConfirm, toast } from '../state/ui.js';

const mb = (n) => (n / 1048576).toFixed(n > 104857600 ? 0 : 1) + ' MB';

/* ---------------- Downloads ---------------- */
export function Downloads() {
  const items = useStore(downloads, (s) => s.items);
  const active = useStore(downloads, (s) => s.active);
  const tracks = useMemo(() => downloadedTracks(), [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const size = Object.values(items).reduce((n, d) => n + (d.size || 0), 0);
  const busy = Object.entries(active);
  return (
    <div className="page n2">
      <h1 className="page-title">Downloads</h1>
      <p className="muted page-lead">
        Songs kept on this device play without internet. Only songs whose artists allow downloads can be saved: look for <b>Download</b> in a song's ··· menu
        (free songs on Audius, and Neevora Originals on the website). Songs from YouTube only stream.
      </p>
      {busy.length > 0 && (
        <div className="dl-active">
          {busy.map(([id, p]) => (
            <div key={id} className="dl-row">
              <Spinner size={16} />
              <span>Downloading… {p.total > 0 ? Math.round((p.done / p.total) * 100) + '%' : p.done > 0 ? mb(p.done) : ''}</span>
              {p.total > 0 && <span className="dl-bar" style={{ '--p': (p.done / p.total) * 100 + '%' }} />}
            </div>
          ))}
        </div>
      )}
      {tracks.length === 0 ? (
        <Empty icon="download" title="No downloads yet">
          Open a free Audius song's ··· menu and pick Download. It will play here even with no signal.
        </Empty>
      ) : (
        <>
          <ActionRow source="downloads" onPlay={() => playList(tracks, 0, 'downloads')} onShuffle={() => playShuffled(tracks, 'downloads')}>
            <span className="muted small">
              {tracks.length} song{tracks.length === 1 ? '' : 's'} · {mb(size)}
            </span>
            <button
              className="btn"
              onClick={async () => {
                if (await askConfirm({ title: 'Remove all downloads?', message: 'They will stream again when you play them.', confirm: 'Remove all', danger: true })) {
                  await removeAllDownloads();
                  toast('Downloads removed');
                }
              }}
            >
              Remove all
            </button>
          </ActionRow>
          <TrackList tracks={tracks} source="downloads" />
        </>
      )}
    </div>
  );
}

/* ---------------- Wake up to music (Android) ---------------- */
const Alarm_ = IS_ANDROID ? registerPlugin('NeevoraAlarm') : null;
const DAYS = [
  [2, 'M'],
  [3, 'T'],
  [4, 'W'],
  [5, 'T'],
  [6, 'F'],
  [7, 'S'],
  [1, 'S'],
];
const DAY_NAMES = { 1: 'Sun', 2: 'Mon', 3: 'Tue', 4: 'Wed', 5: 'Thu', 6: 'Fri', 7: 'Sat' };

function whenText(next) {
  if (!next) return null;
  const d = new Date(next);
  const now = new Date();
  const mins = Math.round((next - Date.now()) / 60000);
  const h = Math.floor(mins / 60);
  const left = h >= 1 ? `${h} h ${mins % 60} min` : `${mins} min`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === d.toDateString();
  const day = d.toDateString() === now.toDateString() ? 'today' : tomorrow ? 'tomorrow' : DAY_NAMES[d.getDay() + 1];
  return `Rings ${day} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} (in ${left})`;
}

export function Alarm() {
  const lib = useStore(library);
  const dls = useStore(downloads, (s) => s.items);
  const [st, setSt] = useState(null);
  const [time, setTime] = useState('07:00');
  const [days, setDays] = useState([2, 3, 4, 5, 6]);
  const [gentle, setGentle] = useState(true);
  const [from, setFrom] = useState('liked');

  useEffect(() => {
    Alarm_?.get().then((s) => {
      setSt(s);
      setTime(`${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')}`);
      if (s.days?.length || s.on) setDays(s.days || []);
      setGentle(s.gentle !== false);
      if (s.label) setFrom(s.label);
    });
  }, []);

  // Where the songs come from: only songs Android can play by itself.
  const sources = useMemo(() => {
    const recent = Object.values(history.get().songs)
      .sort((a, b) => b.last - a.last)
      .map((e) => e.t);
    const list = [
      ['recent', 'Recently played', recent],
      ['liked', 'Liked Songs', lib.liked],
      ['downloads', 'Downloads', Object.values(dls).map((d) => d.track)],
      ...lib.playlists.map((p) => ['pl:' + p.id, p.name, p.tracks]),
    ];
    return list.map(([id, name, tracks]) => ({ id, name, songs: tracks.map(nativeItem).filter(Boolean).slice(0, 40) }));
  }, [lib, dls]);
  const chosen = sources.find((s) => s.id === from && s.songs.length) || sources.find((s) => s.songs.length) || sources[0];

  if (!Alarm_) return <Empty icon="alarm" title="Wake up to music works in the Android app" />;
  if (!st) return <Spinner />;

  const save = async (on = true) => {
    const [hour, minute] = time.split(':').map(Number);
    const r = await Alarm_.set({ on, hour, minute, days, gentle, label: chosen?.id || '', songs: chosen?.songs || [] });
    setSt(r);
    if (on && !r.allowed) toast('Allow Neevora to set alarms, then save again');
    else toast(on ? whenText(r.next) || 'Alarm saved' : 'Alarm off');
  };

  return (
    <div className="page n2 alarm-page">
      <h1 className="page-title">Wake up to music</h1>
      <p className="muted page-lead">Neevora's alarm plays your songs, gently getting louder. If a song can't load, your phone's alarm sound plays instead, so it never stays silent.</p>

      <div className={'alarm-card' + (st.on ? ' on' : '')}>
        <input className="alarm-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Alarm time" />
        <div className="alarm-days" role="group" aria-label="Repeat on">
          {DAYS.map(([d, l]) => (
            <button key={d} className={days.includes(d) ? 'on' : ''} aria-pressed={days.includes(d)} aria-label={DAY_NAMES[d]} onClick={() => setDays((x) => (x.includes(d) ? x.filter((k) => k !== d) : [...x, d]))}>
              {l}
            </button>
          ))}
        </div>
        <p className="muted small">{days.length ? 'Repeats every ' + DAYS.filter(([d]) => days.includes(d)).map(([d]) => DAY_NAMES[d]).join(', ') : 'Rings once'}</p>
        {st.on && <p className="alarm-next">{whenText(st.next)}</p>}
      </div>

      <section className="section">
        <div className="section-head">
          <h2>Wake up with</h2>
        </div>
        <div className="chips">
          {sources.map((s) => (
            <button key={s.id} className={'chip' + (s.id === chosen?.id ? ' on' : '')} onClick={() => setFrom(s.id)} disabled={!s.songs.length} title={s.songs.length ? '' : 'No songs here can play on their own'}>
              {s.name} · {s.songs.length}
            </button>
          ))}
        </div>
        <p className="muted small">Only songs Android can play by itself count here (free Audius songs, Community, Downloads, songs on your phone). YouTube songs can't wake you.</p>
      </section>

      <label className="set-row">
        <span>
          <b>Gentle start</b>
          <small className="muted"> The music starts quiet and rises over a minute</small>
        </span>
        <span className="toggle">
          <input type="checkbox" checked={gentle} onChange={(e) => setGentle(e.target.checked)} />
          <span className="toggle-track" />
        </span>
      </label>

      {!st.allowed && (
        <p className="note">
          Android asks you to allow alarms for Neevora.{' '}
          <button className="link-btn" onClick={() => Alarm_.openPermission()}>
            Allow alarms
          </button>
        </p>
      )}

      <div className="alarm-actions">
        <button className="btn btn--accent" onClick={() => save(true)}>
          <Icon name="alarm" size={18} /> {st.on ? 'Save alarm' : 'Turn alarm on'}
        </button>
        {st.on && (
          <button className="btn" onClick={() => save(false)}>
            Turn off
          </button>
        )}
        <button
          className="btn"
          onClick={async () => {
            await save(st.on);
            Alarm_.test();
            toast('Testing your alarm: stop it from the notification');
          }}
        >
          Test now
        </button>
      </div>
    </div>
  );
}
