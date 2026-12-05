// Neevora's own confirm and rename boxes (see askConfirm / askText in state/ui.js).
import { useEffect, useRef } from 'react';
import Icon from './Icon.jsx';
import { useStore } from '../lib/store.js';
import { answerDialog, ui } from '../state/ui.js';

export default function Dialog() {
  const d = useStore(ui, (s) => s.dialog);
  const field = useRef(null);
  const ok = useRef(null);

  useEffect(() => {
    if (!d) return;
    const t = setTimeout(() => (d.kind === 'text' ? field.current?.select() : ok.current?.focus()), 60);
    const onKey = (e) => e.key === 'Escape' && answerDialog(null);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [d]);

  if (!d) return null;
  const submit = (e) => {
    e.preventDefault();
    if (d.kind === 'text') {
      const v = field.current.value.trim();
      if (v) answerDialog(v);
    } else answerDialog(true);
  };
  return (
    <div className="dialog" role="presentation" onClick={() => answerDialog(null)}>
      <form
        key={d.key}
        className={'dialog-card' + (d.danger ? ' dialog-card--danger' : '')}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <button type="button" className="icon-btn dialog-x" aria-label="Close" title="Close" onClick={() => answerDialog(null)}>
          <Icon name="close" size={20} />
        </button>
        {d.danger && (
          <span className="dialog-icon" aria-hidden="true">
            <Icon name="trash" size={22} />
          </span>
        )}
        <h2 id="dialog-title">{d.title}</h2>
        {d.message && <p>{d.message}</p>}
        {d.kind === 'text' && (
          <label className="field">
            {d.label && <span>{d.label}</span>}
            <input ref={field} defaultValue={d.value || ''} maxLength={d.max || 100} aria-label={d.label || d.title} />
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={() => answerDialog(null)}>
            {d.cancel || 'Cancel'}
          </button>
          <button ref={ok} type="submit" className={'btn ' + (d.danger ? 'btn--danger' : 'btn--accent')}>
            {d.confirm || 'OK'}
          </button>
        </div>
      </form>
    </div>
  );
}
