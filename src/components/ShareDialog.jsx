// Share a playlist: a QR code friends scan with their phone camera, and the link.
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { Spinner } from './common.jsx';
import { shareLink, sharePlaylist } from '../state/shared.js';
import { toast } from '../state/ui.js';

// The QR code as one SVG path (dark squares), so it stays sharp at any size.
export function QrCode({ text, size = 220 }) {
  const svg = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4},${r + 4}h1v1h-1z`;
    return { n: n + 8, d };
  }, [text]);
  return (
    <svg className="qr" width={size} height={size} viewBox={`0 0 ${svg.n} ${svg.n}`} role="img" aria-label="QR code for the shared playlist link" shapeRendering="crispEdges">
      <rect width={svg.n} height={svg.n} fill="#fff" />
      <path d={svg.d} fill="#000" />
    </svg>
  );
}

export default function ShareDialog({ playlist, onClose }) {
  const [info, setInfo] = useState(playlist.shared || null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (info) return;
    sharePlaylist(playlist.id).then(setInfo, (e) => setError(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const link = info?.key ? shareLink(info) : null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copied');
    } catch {
      toast('Copy the link from the box');
    }
  };

  return (
    <Modal onClose={onClose} className="share-card" label={`Share ${playlist.name}`}>
        <h2>Share “{playlist.name}”</h2>
        {error && <p className="warn">{error}</p>}
        {!info && !error && (
          <p className="muted">
            <Spinner size={16} /> Making a shared copy…
          </p>
        )}
        {info && !link && <p className="muted">This playlist was shared with you to listen. Only people with the “add songs” link can change it.</p>}
        {link && (
          <>
            <p className="muted small">Friends scan this with their phone camera, or open the link. Everyone with it can play the playlist and add or remove songs.</p>
            <div className="share-qr">
              <QrCode text={link} />
            </div>
            <div className="share-link">
              <input readOnly value={link} aria-label="Shared playlist link" onFocus={(e) => e.target.select()} />
              <button className="btn btn--accent" onClick={copy}>
                <Icon name="link" size={16} /> Copy
              </button>
            </div>
            <p className="muted small">Songs stored on someone's own device can't be shared. Each phone plays the songs from their usual sources.</p>
          </>
        )}
        <div className="dialog-actions">
          <button className="btn" onClick={onClose}>
            Done
          </button>
        </div>
    </Modal>
  );
}
