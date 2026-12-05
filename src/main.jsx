import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './fonts.css';
import './styles.css';
import './spatial.css';
import './motion.css';
import './theme.css';
import './fx.css';
import './community.css';
import './features.css';
import './features3.css'; // lyrics cards, recap, downloads, alarm, listen together, cast
import './motion-pro.css'; // the final motion layer (full and light effects)
import './lib/perf.js'; // full or light visual effects for this device (before the first paint)
import { initSpatial } from './lib/spatial.js';
import { initMotion } from './lib/motion.js';
import { initTooltips } from './lib/tooltip.js';
import { IS_APP, IS_NATIVE } from './lib/server.js';

initSpatial();
initMotion();
initTooltips();
if (IS_NATIVE) import('./lib/native.js').then((m) => m.initNative());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Make Neevora installable (production build only).
if (import.meta.env.PROD && !IS_APP && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
