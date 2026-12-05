// Shown while there's no internet: what still works.
import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { HAS_PHONE_MUSIC } from '../state/local.js';
import { IS_NATIVE } from '../lib/server.js';

export default function OfflineBanner() {
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  }, []);
  if (!offline) return null;
  return (
    <div className="offline-banner" role="status">
      <Icon name="wave" size={16} />
      {IS_NATIVE ? (
        <span>
          You're offline. {HAS_PHONE_MUSIC && <a href="#/phone">Songs on this phone</a>}
          {HAS_PHONE_MUSIC ? ', ' : ''}
          <a href="#/library">your songs</a> and Neev's songs still play; the rest comes back with the internet.
        </span>
      ) : (
        <span>
          You're offline. <a href="#/library">Your songs</a> still play; the rest comes back with the internet.
        </span>
      )}
    </div>
  );
}
