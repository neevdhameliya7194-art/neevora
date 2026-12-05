// Cast to TV and speakers (Android app, Google Cast: CastPlugin.java).
// The TV or speaker streams each song itself. Songs it can reach: free Audius
// songs, Neevora Originals and Community songs. YouTube songs and songs stored
// on the phone keep playing on the phone.
import { registerPlugin } from '@capacitor/core';
import { createStore } from './store.js';
import { IS_ANDROID } from './server.js';
import { CLOUD } from './community.js';

export const Cast = IS_ANDROID ? registerPlugin('NeevoraCast') : null;
export const cast = createStore({ available: false, connected: false, device: null });

// An address the TV can fetch by itself.
export function castUrl(track) {
  const src = track?.src || '';
  if (/^https:\/\//.test(src) && !/^https:\/\/localhost/.test(src)) return src;
  if (track?.id?.startsWith('own:') && /^\/[\w/.-]+$/.test(src)) return CLOUD + src;
  return null;
}

if (Cast) {
  // The Cast service starts a moment after the app does.
  const ask = () => Cast.state().then((s) => cast.set({ available: !!s.available, connected: !!s.connected, device: s.device || null })).catch(() => {});
  setTimeout(ask, 1500);
  setTimeout(ask, 6000);
  Cast.addListener('session', (e) => cast.set({ available: true, connected: !!e.connected, device: e.connected ? e.device : null }));
}

export const chooseCastDevice = () => Cast?.choose().catch(() => {});
