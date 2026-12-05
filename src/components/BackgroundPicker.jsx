import { useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Spinner } from './common.jsx';
import { useStore } from '../lib/store.js';
import { player } from '../state/player.js';
import {
  SCENES, background, photo, removePhoto, setMode, setPhotoFromFile, setPhotoFromUrl, setScene,
} from '../state/background.js';
import { toast } from '../state/ui.js';

function Option({ active, label, onClick, children, className = '' }) {
  return (
    <button className={'bg-option ' + className + (active ? ' active' : '')} onClick={onClick} aria-pressed={active}>
      <span className="bg-swatch">{children}</span>
      <span className="bg-label">
        {active && <Icon name="check" size={14} />}
        {label}
      </span>
    </button>
  );
}

export default function BackgroundPicker() {
  const bg = useStore(background);
  const photoSrc = useStore(photo, (s) => s.src);
  const art = useStore(player, (s) => s.queue[s.index]?.artwork || null);
  const fileInput = useRef(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (job, done) => {
    setBusy(true);
    try {
      await job();
      toast(done);
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-picker">
      <div className="bg-grid">
        <Option active={bg.mode === 'artwork'} label="Now playing" onClick={() => setMode('artwork')}>
          {art ? <img src={art} alt="" /> : <Icon name="music" size={26} />}
          <small className="bg-tag">Changes with every song</small>
        </Option>

        <Option
          active={bg.mode === 'photo' && !!photoSrc}
          label={photoSrc ? 'Your photo' : 'Upload photo'}
          className="bg-option--photo"
          onClick={() => (photoSrc ? setMode('photo') : fileInput.current?.click())}
        >
          {photoSrc ? <img src={photoSrc} alt="" /> : busy ? <Spinner size={22} /> : <Icon name="upload" size={26} />}
        </Option>

        {SCENES.map((s) => (
          <Option key={s.id} active={bg.mode === 'scene' && bg.scene === s.id} label={s.name} onClick={() => setScene(s.id)}>
            <span
              className="bg-scene"
              style={{
                background: `radial-gradient(circle at 25% 30%, ${s.colors[0]}, transparent 60%), radial-gradient(circle at 80% 75%, ${s.colors[1]}, transparent 60%), radial-gradient(circle at 70% 15%, ${s.colors[2]}, transparent 50%), ${s.base}`,
              }}
            />
          </Option>
        ))}
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) run(() => setPhotoFromFile(file), 'Background updated');
        }}
      />

      <div className="bg-actions">
        <button className="btn" onClick={() => fileInput.current?.click()} disabled={busy}>
          <Icon name="upload" size={16} /> {photoSrc ? 'Change photo' : 'Upload from device'}
        </button>
        {photoSrc && (
          <button className="btn btn--danger" onClick={() => (removePhoto(), toast('Photo removed'))}>
            <Icon name="trash" size={16} /> Remove photo
          </button>
        )}
      </div>

      <form
        className="bg-link"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim()) run(() => setPhotoFromUrl(link), 'Background updated').then((ok) => ok && setLink(''));
        }}
      >
        <Icon name="link" size={16} />
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="…or paste an image link" aria-label="Image link" />
        <button className="btn btn--accent" disabled={!link.trim() || busy}>
          Use
        </button>
      </form>

      <div className="bg-sliders">
        {bg.mode !== 'scene' && (
          <label className="slider">
            <span>
              Blur <b>{bg.blur}</b>
            </span>
            <input
              type="range"
              className="range"
              min={0}
              max={120}
              value={bg.blur}
              style={{ '--p': (bg.blur / 120) * 100 + '%' }}
              onChange={(e) => background.set({ blur: Number(e.target.value) })}
            />
          </label>
        )}
        <label className="slider">
          <span>
            Dim <b>{Math.round(bg.dim * 100)}%</b>
          </span>
          <input
            type="range"
            className="range"
            min={0}
            max={0.85}
            step={0.01}
            value={bg.dim}
            style={{ '--p': (bg.dim / 0.85) * 100 + '%' }}
            onChange={(e) => background.set({ dim: Number(e.target.value) })}
          />
        </label>
        <label className="toggle">
          <input type="checkbox" checked={bg.motion} onChange={(e) => background.set({ motion: e.target.checked })} />
          <span className="toggle-track" />
          Moving light
        </label>
      </div>
    </div>
  );
}
