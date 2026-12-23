// Smart playlists (state/smart.js): the "New smart playlist" pop-up and a
// smart playlist's page (#/smart/<id>).
import GlidePill from '../components/GlidePill.jsx';
import '../mixes.css';
import { useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import Modal from '../components/Modal.jsx';
import { ActionRow, Hero } from '../components/Hero.jsx';
import { Cover, Empty } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { go } from '../lib/router.js';
import { history } from '../state/history.js';
import { library } from '../state/library.js';
import { playList, playShuffled } from '../state/player.js';
import { askConfirm, toast } from '../state/ui.js';
import { LIMITS, RULES, choices, createSmart, deleteSmart, pool, ruleText, smart, smartTracks, updateSmart } from '../state/smart.js';
import { signals } from '../state/signals.js';

const ASK_LABEL = { artist: 'Artist', year: 'Year or decade', genre: 'Genre' };

// The pop-up to make (or change) a smart playlist.
export function SmartDialog({ item = null, onClose }) {
  // An unknown rule (saved by a newer version of Neevora) opens as Most played.
  const [rule, setRule] = useState(RULES[item?.rule] ? item.rule : 'most');
  const [value, setValue] = useState(item?.value || '');
  const [limit, setLimit] = useState(item?.limit || 50);
  const [name, setName] = useState(item && item.name !== ruleText(item) ? item.name : '');
  const ask = RULES[rule].ask;
  const options = useMemo(() => (ask && ask !== 'period' ? choices(ask) : []), [ask]);
  const pick = (r) => {
    setRule(r);
    setValue(r === 'most' ? 'all' : '');
  };
  const shown = ask === 'period' ? value || 'all' : value;
  const preview = smartTracks({ rule, value: shown, limit });
  const done = () => {
    try {
      if (item) {
        updateSmart(item.id, { rule, value: shown, limit, ...(name.trim() ? { name: name.trim().slice(0, 80) } : { name: ruleText({ rule, value: shown }) }) });
        toast('Smart playlist updated');
      } else {
        const id = createSmart({ rule, value: shown, name, limit });
        toast('Smart playlist made. It keeps itself up to date.');
        go('/smart/' + id);
      }
      onClose();
    } catch (e) {
      toast(e.message);
    }
  };
  return (
    <Modal onClose={onClose} className="smart-dialog" label={item ? 'Change smart playlist' : 'New smart playlist'}>
      <h2>{item ? 'Change smart playlist' : 'New smart playlist'}</h2>
      <p className="muted small">It fills itself from what you play and like, and stays up to date.</p>
      <div className="smart-rules" role="radiogroup" aria-label="Rule">
        {Object.entries(RULES).map(([id, r]) => (
          <button key={id} type="button" role="radio" aria-checked={rule === id} className={'smart-rule' + (rule === id ? ' on' : '')} onClick={() => pick(id)}>
            <Icon name={r.icon} size={18} />
            <span>{r.label}</span>
          </button>
        ))}
      </div>
      {ask === 'period' && (
        <div className="segmented" role="group" aria-label="Period">
          <GlidePill />
          {[
            ['all', 'All time'],
            ['30', 'Last 30 days'],
          ].map(([v, l]) => (
            <button key={v} type="button" className={shown === v ? 'on' : ''} onClick={() => setValue(v)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {ask && ask !== 'period' && (
        <label className="field">
          <span>{ASK_LABEL[ask]}</span>
          {options.length ? (
            <select value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">Choose…</option>
              {options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : (
            <small className="muted">Play a few songs first: this list comes from your own music.</small>
          )}
        </label>
      )}
      <div className="song-list-row">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={ruleText({ rule, value: shown || '…' })} maxLength={80} aria-label="Playlist name (optional)" />
        <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label="How many songs">
          {LIMITS.map((n) => (
            <option key={n} value={n}>
              Up to {n} songs
            </option>
          ))}
        </select>
      </div>
      <p className="muted small">{preview.length ? `${preview.length} song${preview.length === 1 ? '' : 's'} right now` : 'No songs fit yet. It fills up as you listen.'}</p>
      <div className="dialog-actions">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn--accent" disabled={Boolean(ask && ask !== 'period' && !value)} onClick={done}>
          {item ? 'Save' : 'Make playlist'}
        </button>
      </div>
    </Modal>
  );
}

// Library: a smart playlist's card (the ✦ marks it as smart).
export function SmartCards() {
  const items = useStore(smart, (s) => s.items);
  useStore(history);
  useStore(library, (s) => s.liked);
  useStore(signals, (s) => s.hidden);
  const all = items.length ? pool() : [];
  const now = Date.now();
  return items.map((p) => {
    const tracks = smartTracks(p, now, all);
    return (
      <a key={p.id} className="card smart-card" href={'#/smart/' + p.id}>
        <div className="card-art">
          <Cover tracks={tracks} icon={RULES[p.rule]?.icon || 'music'} />
          <span className="card-badge smart-badge" title="Smart playlist">
            ✦ Smart
          </span>
        </div>
        <div className="card-title">{p.name}</div>
        <div className="card-sub">{tracks.length} songs · updates itself</div>
      </a>
    );
  });
}

export default function SmartPlaylist({ id }) {
  const item = useStore(smart, (s) => s.items.find((x) => x.id === id) || null);
  useStore(history);
  useStore(library, (s) => s.liked);
  useStore(signals, (s) => s.hidden); // a song hidden from its menu leaves straight away
  const [editing, setEditing] = useState(false);
  if (!item) {
    return (
      <div className="page">
        <Empty icon="queue" title="This smart playlist was deleted" />
      </div>
    );
  }
  const tracks = smartTracks(item);
  const source = 'smart:' + item.id;
  const remove = async () => {
    if (await askConfirm({ title: `Delete "${item.name}"?`, message: 'Only the rule is deleted: your songs, likes and history stay.', confirm: 'Delete', danger: true })) {
      deleteSmart(item.id);
      toast('Smart playlist deleted');
      go('/library');
    }
  };
  return (
    <div className="page">
      <Hero art={<Cover tracks={tracks} icon={RULES[item.rule]?.icon || 'music'} />} kind="✦ Smart playlist" title={item.name} meta={<span>{ruleText(item)} · {tracks.length} songs · updates itself as you listen</span>} />
      <ActionRow source={source} onPlay={() => tracks.length && playList(tracks, 0, source)} onShuffle={() => tracks.length && playShuffled(tracks, source)}>
        <button className="btn" onClick={() => setEditing(true)}>
          <Icon name="edit" size={16} /> Change rule
        </button>
        <button className="icon-btn" aria-label="Delete smart playlist" title="Delete" onClick={remove}>
          <Icon name="trash" size={20} />
        </button>
      </ActionRow>
      {tracks.length ? (
        <TrackList tracks={tracks} source={source} />
      ) : (
        <Empty icon="queue" title="No songs fit this rule yet">
          It fills up by itself as you play and like songs.
        </Empty>
      )}
      {editing && <SmartDialog item={item} onClose={() => setEditing(false)} />}
    </div>
  );
}
