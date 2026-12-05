// Cast to a TV or speaker (Android app). Lit up while casting.
import Icon from './Icon.jsx';
import { useStore } from '../lib/store.js';
import { cast, chooseCastDevice } from '../lib/cast.js';

export default function CastButton({ size = 20 }) {
  const c = useStore(cast);
  if (!c.available) return null;
  const label = c.connected ? `Casting to ${c.device || 'your TV'}` : 'Cast to a TV or speaker';
  return (
    <button className={'icon-btn cast-btn' + (c.connected ? ' on' : '')} aria-label={label} title={label} onClick={chooseCastDevice}>
      <Icon name="cast" size={size} />
    </button>
  );
}

// "Playing on Living room TV" under the song, while casting.
export function CastNote() {
  const c = useStore(cast);
  if (!c.connected) return null;
  return (
    <button className="cast-note" onClick={chooseCastDevice}>
      <Icon name="cast" size={14} /> Playing on {c.device || 'your TV'}
    </button>
  );
}
