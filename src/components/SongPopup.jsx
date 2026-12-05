import Icon from './Icon.jsx';
import { useStore } from '../lib/store.js';
import { hideSongPopup, openNowPlaying, ui } from '../state/ui.js';

// A small floating card announcing the next song, shown when the music moves
// on by itself (or by next/previous) while the now-playing view is hidden.
export default function SongPopup() {
  const popup = useStore(ui, (s) => s.popup);
  if (!popup) return null;
  const { track } = popup;
  return (
    <div key={popup.key} className="song-popup" role="status" aria-live="polite">
      <button
        className="song-popup-main"
        onClick={() => {
          hideSongPopup();
          openNowPlaying();
        }}
      >
        <img src={track.artwork} alt="" />
        <span>
          <small>Now playing</small>
          <b>{track.title}</b>
          <em>{track.artist}</em>
        </span>
      </button>
      <button className="icon-btn" aria-label="Dismiss" onClick={hideSongPopup}>
        <Icon name="close" size={16} />
      </button>
      <span className="song-popup-timer" />
    </div>
  );
}
