// "What's new" card, shown once after the Android app updates itself.
import Icon from './Icon.jsx';
import { useStore } from '../lib/store.js';
import { closeWhatsNew, label, whatsNew } from '../state/updates.js';

export default function WhatsNew() {
  const entries = useStore(whatsNew, (s) => s.entries);
  if (!entries?.length) return null;
  return (
    <div className="whatsnew" role="dialog" aria-modal="true" aria-labelledby="whatsnew-title" onClick={closeWhatsNew}>
      <div className="whatsnew-card" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn dialog-x" aria-label="Close" title="Close" onClick={closeWhatsNew}>
          <Icon name="close" size={20} />
        </button>
        <img src="/logo.png" alt="" width="56" height="56" />
        <h2 id="whatsnew-title">What's new in Neevora {entries[0].label || label(entries[0].version)}</h2>
        <ul>
          {entries.map((e) => (
            <li key={e.version}>
              <b>{e.label || label(e.version)}</b>
              <span>{e.notes}</span>
            </li>
          ))}
        </ul>
        <button className="btn btn--accent" onClick={closeWhatsNew}>
          <Icon name="check" size={16} /> Got it
        </button>
      </div>
    </div>
  );
}

// Settings: what the newest version added (only that one, not every older version).
export function ReleaseNotes({ list }) {
  if (!list?.length) return null;
  return (
    <ul className="release-notes">
      {list.slice(0, 1).map((e) => (
        <li key={e.version}>
          <div>
            <b>{e.label || label(e.version)}</b>
            <span className="muted small">{e.date ? new Date(e.date).toLocaleDateString() : ''}</span>
          </div>
          <p>{e.notes}</p>
        </li>
      ))}
    </ul>
  );
}
