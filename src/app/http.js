// Web requests made by the phone itself (no PC in between).
// Inside the Android app they go through Android's own HTTP client
// (Capacitor), which isn't limited by browser cross-site rules, so the app
// can talk to Apple, Deezer, Wikipedia and LRCLIB directly.
// When testing app mode in a desktop browser, the dev server relays them.
import { CapacitorHttp } from '@capacitor/core';

const native = typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();

function response(status, text, url) {
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

// No connection (or the site can't be reached): one clear message instead of
// Android's technical one ("Unable to resolve host …").
const offlineError = () =>
  Object.assign(new Error("You're offline. Connect to the internet to see this — Neevora Originals still play."), { offline: true, status: 0 });

// These answer browsers directly (they allow cross-site requests).
const DIRECT = /^(itunes\.apple\.com|lrclib\.net|en\.wikipedia\.org|api\.audius\.co)$/;

export async function phoneFetch(url, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (native) {
    const send = () =>
      CapacitorHttp.request({
        url,
        method: opts.method || 'GET',
        headers,
        data: opts.body,
        responseType: 'text',
        connectTimeout: 12000, // slow connections get time; a dead one is retried
        readTimeout: 20000,
      });
    let r;
    // A request can fail once while the phone's connection wakes up
    // (just opened, or after switching networks): try twice more before giving up.
    for (let attempt = 1; ; attempt++) {
      try {
        r = await send();
        break;
      } catch {
        if (attempt >= 3) throw offlineError();
        await new Promise((ok) => setTimeout(ok, 1200 * attempt));
      }
    }
    const text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '');
    return response(r.status, text, url);
  }
  // The website on the cloud helper talks to the cloud helper directly (same site).
  if (url.startsWith(location.origin + '/')) {
    let r;
    try {
      r = await fetch(url, { method: opts.method || 'GET', headers, body: opts.body });
    } catch {
      throw offlineError();
    }
    return response(r.status, await r.text(), url);
  }
  // Sites that let browsers ask them directly: ask from the listener's own
  // connection. (Apple refuses many requests coming from the cloud's shared
  // addresses, so search must not go through the cloud.)
  if (DIRECT.test(new URL(url).hostname) && (opts.method || 'GET') === 'GET') {
    try {
      const d = await fetch(url, { headers: { Accept: headers.Accept || headers.accept || 'application/json' } });
      return response(d.status, await d.text(), url);
    } catch {
      /* blocked or offline: try through the cloud helper below */
    }
  }
  // Other sites: relayed by the cloud helper (or by the dev server when testing).
  let r;
  try {
    r = await fetch('/__phone-fetch?url=' + encodeURIComponent(url), {
      method: opts.method || 'GET',
      headers: { 'x-relay-headers': JSON.stringify(headers), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body,
    });
  } catch {
    throw offlineError();
  }
  return response(r.status, await r.text(), url);
}
