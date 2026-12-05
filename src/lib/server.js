// Is Neevora running as the Android app?
// In the app, the screens come from the app itself and requests are answered
// on the phone (src/app/backend.js), so it works without the PC.
// For testing on a computer, app mode can be switched on in the dev server:
//   localStorage.setItem('neevora.appMode', '1')  (npm run dev only)
const native = typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();
let devAppMode = false;
try {
  devAppMode = import.meta.env.DEV && localStorage.getItem('neevora.appMode') === '1';
} catch {
  devAppMode = false;
}

// The permanent website (on the free cloud helper) runs the app's own code too.
export const IS_HOSTED = Boolean(__NEEVORA_HOSTED__);
export const IS_NATIVE = native;
// Which app: Android (Neevora's own Android parts: Media3 player, songs on the
// phone, in-app updates, picture-in-picture) or iPhone/iPad (web parts only).
const platform = native ? window.Capacitor.getPlatform?.() : 'web';
export const IS_ANDROID = native && platform === 'android';
export const IS_IOS = native && platform === 'ios';
export const IS_APP = native || devAppMode || IS_HOSTED;
// Features answered by the Neevora cloud (the leaderboard, finding a song from
// its lyrics): in the app and on the website, not on the plain PC server.
export const HAS_CLOUD = IS_APP && (IS_HOSTED || Boolean(String(__NEEVORA_CLOUD__ || '')));
