// Small caches kept on the phone (artist photos, lyrics…), so pages open
// fast and keep working with a weak connection.
const PREFIX = 'neevora.c.';

export function phoneCache(name, maxEntries = 300) {
  const key = PREFIX + name;
  let data = {};
  try {
    data = JSON.parse(localStorage.getItem(key) || '{}');
  } catch {
    data = {};
  }
  let timer;
  const persist = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const keys = Object.keys(data);
      // Over the limit: drop the oldest entries.
      for (const k of keys.slice(0, Math.max(0, keys.length - maxEntries))) delete data[k];
      try {
        localStorage.setItem(key, JSON.stringify(data));
      } catch {
        // Storage full: start this cache again.
        data = {};
        try {
          localStorage.removeItem(key);
        } catch {
          /* nothing */
        }
      }
    }, 800);
  };
  return {
    get: (k) => data[k],
    set: (k, v) => {
      delete data[k]; // re-insert so it counts as newest
      data[k] = v;
      persist();
    },
  };
}
