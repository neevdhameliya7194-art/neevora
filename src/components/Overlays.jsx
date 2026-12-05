import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useStore } from '../lib/store.js';
import { closeMenu, ui } from '../state/ui.js';
import { zoom } from '../state/settings.js';

export function ContextMenu() {
  const menu = useStore(ui, (s) => s.menu);
  const [sub, setSub] = useState(null);
  const ref = useRef(null);

  useEffect(() => setSub(null), [menu]);

  useEffect(() => {
    if (!menu) return;
    const outside = (e) => ref.current && !ref.current.contains(e.target) && closeMenu();
    const key = (e) => e.key === 'Escape' && closeMenu();
    const scroll = (e) => ref.current && !ref.current.contains(e.target) && closeMenu();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', closeMenu);
    ref.current?.querySelector('button')?.focus();
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
      document.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [menu]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !menu) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const z = zoom();
    const vw = innerWidth / z;
    const vh = innerHeight / z;
    let x = menu.x;
    let y = menu.y;
    if (x + w > vw - 8) x = Math.max(8, vw - w - 8);
    if (y + h > vh - 8) y = Math.max(8, vh - h - 8);
    el.style.left = x + 'px';
    el.style.top = y + 'px';
  }, [menu, sub]);

  if (!menu) return null;
  const items = sub || menu.items;
  return (
    <div className="menu" ref={ref} role="menu" style={{ left: menu.x, top: menu.y }}>
      {items.map((it, i) =>
        it.divider ? (
          <hr key={i} />
        ) : (
          <button
            key={i}
            role="menuitem"
            className="menu-item"
            onClick={() => {
              if (it.sub) setSub([{ icon: 'chevron-left', label: 'Back', back: true }, ...it.sub()]);
              else if (it.back) setSub(null);
              else {
                closeMenu();
                it.onClick();
              }
            }}
          >
            <Icon name={it.icon} size={18} />
            <span>{it.label}</span>
            {it.sub && <Icon name="chevron-right" size={16} className="menu-arrow" />}
          </button>
        ),
      )}
    </div>
  );
}

export function Toasts() {
  const toasts = useStore(ui, (s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}
