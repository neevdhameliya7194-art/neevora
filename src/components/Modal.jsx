// A pop-up that always opens in front of everything, in the middle of the
// screen, wherever it was opened from. It's drawn at the top of the page
// (a portal), not inside the page: a page that's sliding in (or a playlist
// scrolled far down) can't push it off screen. A close button (✕) in its
// corner, tapping outside it, the Back button or Esc close it.
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon.jsx';

let openCount = 0;

export default function Modal({ onClose, label, className = '', children, closeLabel = 'Close' }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', key);
    // The page behind doesn't scroll while the pop-up is open.
    openCount++;
    document.documentElement.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', key);
      if (--openCount <= 0) {
        openCount = 0;
        document.documentElement.classList.remove('modal-open');
      }
    };
  }, [onClose]);
  return createPortal(
    <div className="dialog dialog--portal" role="presentation" onClick={onClose}>
      <div className={'dialog-card ' + className} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {onClose && (
          <button type="button" className="icon-btn dialog-x" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

// For full-screen layers (the recap story): just drawn at the top of the page.
export const OnTop = ({ children }) => createPortal(children, document.body);
