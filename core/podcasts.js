// Open podcasts (RSS): published for anyone to play, so their episodes (mp3
// files) play in Neevora's own player: in the background, on the lock screen
// and in the car.
// Shared by the phone (src/app/backend.js), the cloud worker and the PC server.
// String-based on purpose: the cloud worker has no DOMParser.
//
//   parseFeed(xml, { feed, id, max }) -> { podcast: {id,title,author,artwork,feed,description}, episodes: [track…] }
//   parseDuration('1:02:03' | '3723' | 'PT1H2M3S' | '45 min') -> milliseconds
//   hash16(text) -> 16 hex characters
//   createDirectory({ fetch }) -> { top(country), search(term, country), lookup(id, country) }   (Apple's free podcast directory)
//   fetchFeed(fetch, url, { checkHost }) -> the feed's text, with the safety checks below

const MAX_EPISODES = 200;
const HOUR = 60 * 60 * 1000;

/* ---------- Small helpers ---------- */

// FNV-1a, 64 bits: the same answer on the phone, in the cloud and on the PC.
export function hash16(text) {
  let h = 0xcbf29ce484222325n;
  const bytes = new TextEncoder().encode(String(text));
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', ndash: '–', mdash: '—', copy: '©', reg: '®', trade: '™', bull: '•', middot: '·' };
export function decodeEntities(s) {
  let str = String(s || '');
  if (!str.includes('&')) return str;
  // Show notes are often HTML written as &lt;p&gt;…: the common ones go by
  // plain replacement (fast), "&amp;" last so "&amp;lt;" stays "&lt;".
  if (str.includes('&#')) {
    str = str.replace(/&#(x[0-9a-f]+|\d+);/gi, (all, e) => {
      const n = e[0] === 'x' || e[0] === 'X' ? parseInt(e.slice(1), 16) : parseInt(e, 10);
      try {
        return n > 0 && n < 0x110000 && n !== 38 ? String.fromCodePoint(n) : n === 38 ? '&amp;' : '';
      } catch {
        return '';
      }
    });
  }
  str = str.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&nbsp;', ' ');
  if (/&(?!amp;)[a-z]+;/i.test(str)) str = str.replace(/&(?!amp;)([a-z]+);/gi, (all, e) => NAMED[e.toLowerCase()] ?? all);
  return str.replaceAll('&amp;', '&');
}

// Text of an XML element's content: CDATA kept as it is, entities decoded otherwise.
function text(raw) {
  if (raw == null) return '';
  let out = '';
  let rest = String(raw);
  for (;;) {
    const i = rest.indexOf('<![CDATA[');
    if (i < 0) {
      out += decodeEntities(rest);
      break;
    }
    out += decodeEntities(rest.slice(0, i));
    const end = rest.indexOf(']]>', i + 9);
    out += rest.slice(i + 9, end < 0 ? undefined : end);
    if (end < 0) break;
    rest = rest.slice(end + 3);
  }
  return out.trim();
}

// HTML show notes -> one short line of plain text.
export function plain(html, max = 300) {
  // Only the start is needed: long show notes are cut first (fast on big feeds),
  // without a tag left half-open at the cut.
  let h = String(html || '');
  if (h.length > max * 12) {
    h = h.slice(0, max * 12);
    if (h.lastIndexOf('<') > h.lastIndexOf('>')) h = h.slice(0, h.lastIndexOf('<'));
  }
  // Plain text (most show notes) skips the tag patterns: the cloud worker has
  // only a few milliseconds for a whole feed.
  if (h.includes('<')) {
    if (/<(script|style)/i.test(h)) h = h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
    h = h.replace(/<[^>]*>/g, ' ');
  }
  const s = decodeEntities(h).replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > 0 ? cut.slice(0, sp) : cut) + '…';
}

// The start of a long element's text (enough for a 300-character summary).
const short = (raw) => (raw == null ? '' : text(raw.length > 3000 ? raw.slice(0, 3000) : raw));

// Takes the (often huge) show notes out of an episode, so looking for its
// other details doesn't read through them again and again.
function takeOut(xml, names) {
  const out = {};
  let rest = xml;
  for (const name of names) {
    const i = find(rest, name);
    if (i < 0) continue;
    const j = rest.indexOf('>', i);
    if (j < 0) continue;
    if (rest.charCodeAt(j - 1) === 47) {
      rest = rest.slice(0, i) + rest.slice(j + 1); // <name/>
      continue;
    }
    const k = rest.indexOf('</' + name, j + 1);
    const e = k < 0 ? -1 : rest.indexOf('>', k);
    if (e < 0) continue;
    out[name] = rest.slice(j + 1, k);
    rest = rest.slice(0, i) + rest.slice(e + 1);
  }
  return [out, rest];
}

// A title or name: one line of text as written (no tag stripping: "<Show>" stays).
const line = (s, max = 200) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);

const esc = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Where <name …> starts (not <name2 or <namespace:…>), or -1. Plain string
// search, not a pattern: big feeds have 10 KB of show notes per episode, and
// the cloud worker only has a few milliseconds of work per request.
function find(xml, name) {
  const open = '<' + name;
  for (let i = xml.indexOf(open); i >= 0; i = xml.indexOf(open, i + 1)) {
    const c = xml.charCodeAt(i + open.length);
    if (c === 62 || c === 47 || c === 32 || c === 9 || c === 10 || c === 13) return i; // > / space tab newline
  }
  return -1;
}
// The content of the first <name …>…</name> (raw, CDATA and all), or null.
function tag(xml, name) {
  if (!xml) return null;
  const i = find(xml, name);
  if (i < 0) return null;
  const j = xml.indexOf('>', i);
  if (j < 0) return null;
  if (xml.charCodeAt(j - 1) === 47) return ''; // <name/>
  const k = xml.indexOf('</' + name, j + 1);
  return k < 0 ? null : xml.slice(j + 1, k);
}
// The opening tag itself (for attributes), e.g. <enclosure url="…" />.
function openTag(xml, name) {
  if (!xml) return null;
  const i = find(xml, name);
  const j = i < 0 ? -1 : xml.indexOf('>', i);
  return j < 0 ? null : xml.slice(i, j + 1);
}
function attr(tagText, name) {
  if (!tagText) return null;
  const m = new RegExp(`\\s${esc(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tagText);
  return m ? decodeEntities(m[1] ?? m[2]).trim() : null;
}

// Episode files and pictures only over https (Android refuses plain http).
function https(url) {
  const u = String(url || '').trim();
  if (/^https:\/\/[^\s"'<>]{4,2000}$/i.test(u)) return u;
  if (/^http:\/\/[^\s"'<>]{4,2000}$/i.test(u)) return 'https://' + u.slice(7);
  return null;
}

/* ---------- Durations ---------- */

// <itunes:duration> comes as "3723", "62:03", "1:02:03", "1:02:03.5", "PT1H2M3S",
// "1h 2m 3s", "45 min", or a stray "3723.0". Answer: milliseconds (0 if unknown).
export function parseDuration(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return 0;
  if (/^\d+(\.\d+)?$/.test(v)) return Math.round(Number(v) * 1000);
  if (/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(v)) {
    const nums = v.split(':').map(Number);
    let sec = 0;
    for (const n of nums) sec = sec * 60 + n;
    return Math.round(sec * 1000);
  }
  const iso = /^p(?:(\d+)d)?t?(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(v);
  if (iso && v !== 'p' && v !== 'pt') return Math.round(((Number(iso[1]) || 0) * 86400 + (Number(iso[2]) || 0) * 3600 + (Number(iso[3]) || 0) * 60 + (Number(iso[4]) || 0)) * 1000);
  const h = /(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/.exec(v);
  const m = /(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b/.exec(v);
  const s = /(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/.exec(v);
  if (h || m || s) return Math.round(((Number(h?.[1]) || 0) * 3600 + (Number(m?.[1]) || 0) * 60 + (Number(s?.[1]) || 0)) * 1000);
  return 0;
}

/* ---------- Feeds ---------- */

const PLAYABLE = /^(audio\/|video\/mp4|video\/x-m4v|video\/quicktime)/i;
const AUDIO_EXT = /\.(mp3|m4a|m4b|aac|mp4|ogg|oga|opus|wav|flac)(\?|#|$)/i;

export function parseFeed(xml, { feed = '', id = null, max = MAX_EPISODES } = {}) {
  const src = String(xml || '');
  if (!/<(rss|feed|channel)[\s>]/i.test(src)) throw Object.assign(new Error("That address isn't a podcast feed"), { status: 422 });
  const firstItem = src.search(/<item[\s>]/i);
  // The channel's own details: everything before the first episode, without
  // the <image> and <itunes:owner> blocks (they have their own <title>/<name>).
  const head = (firstItem < 0 ? src : src.slice(0, firstItem)).replace(/<image[\s>][\s\S]*?<\/image>/gi, (m) => m.replace(/<title[\s\S]*?<\/title>/gi, '')).replace(/<itunes:owner[\s>][\s\S]*?<\/itunes:owner>/gi, '');
  const channelImage = attr(openTag(head, 'itunes:image'), 'href') || text(tag(tag(src.slice(0, firstItem < 0 ? undefined : firstItem), 'image') || '', 'url'));
  const title = line(text(tag(head, 'title'))) || 'Podcast';
  const podcast = {
    id: id || hash16(feed),
    title,
    author: line(text(tag(head, 'itunes:author')) || text(tag(head, 'author')) || text(tag(head, 'managingEditor')), 120),
    artwork: https(channelImage),
    feed,
    description: plain(text(tag(head, 'description')) || text(tag(head, 'itunes:summary')), 600),
  };

  const episodes = [];
  const seen = new Set();
  let items = firstItem < 0 ? [] : [...src.slice(firstItem).matchAll(/<item[\s>]([\s\S]*?)<\/item\s*>/gi)].map((m) => m[1]);
  // A very long feed: only its newest episodes are read (with room for ones
  // that can't play), from whichever end the newest are at.
  const keep = max + 50;
  if (items.length > keep) {
    const at = (b) => Date.parse(text(tag(b, 'pubDate')) || '') || 0;
    items = at(items[0]) >= at(items[items.length - 1]) ? items.slice(0, keep) : items.slice(-keep);
  }
  for (const whole of items) {
    const [notes, item] = takeOut(whole, ['content:encoded', 'description', 'itunes:summary']);
    const enc = openTag(item, 'enclosure');
    const url = https(attr(enc, 'url'));
    const type = attr(enc, 'type') || '';
    if (!url || (type ? !PLAYABLE.test(type) : !AUDIO_EXT.test(url))) continue;
    const guid = text(tag(item, 'guid')) || url;
    // Short guids ("1", "42") are only unique inside one feed.
    const key = guid.length >= 16 ? guid : feed + '|' + guid;
    const trackId = 'pod:' + hash16(key);
    if (seen.has(trackId)) continue;
    seen.add(trackId);
    const date = Date.parse(text(tag(item, 'pubDate')) || text(tag(item, 'dc:date')) || '');
    const art = https(attr(openTag(item, 'itunes:image'), 'href'));
    const sizeBytes = Number(attr(enc, 'length')) || 0;
    episodes.push({
      id: trackId,
      title: line(text(tag(item, 'title')) || text(tag(item, 'itunes:title'))) || 'Episode',
      artist: podcast.title,
      artistId: null,
      album: podcast.title,
      albumId: null,
      artwork: art || podcast.artwork,
      duration: parseDuration(text(tag(item, 'itunes:duration'))),
      preview: null,
      src: url,
      published: Number.isFinite(date) ? new Date(date).toISOString() : null,
      description: plain(short(notes['itunes:summary']) || short(notes.description) || short(notes['content:encoded']), 300),
      podcastId: podcast.id,
      explicit: /^(yes|true|explicit)$/i.test(text(tag(item, 'itunes:explicit'))),
      ...(sizeBytes > 0 ? { size: sizeBytes } : {}),
    });
  }
  // Newest first (episodes without a date keep their place at the end).
  const when = (e) => (e.published ? Date.parse(e.published) : 0);
  episodes.sort((a, b) => when(b) - when(a));
  return { podcast, episodes: episodes.slice(0, max) };
}

/* ---------- Fetching a feed safely (cloud worker, PC server) ---------- */

// Only public https sites: no addresses typed as numbers, no local names.
export function publicFeedUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  if (u.protocol === 'http:') u.protocol = 'https:';
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host.startsWith('[') || host.includes(':')) return null;
  if (/^[\d.]+$/.test(host) || /^0x/i.test(host)) return null; // 10.0.0.1, 0x7f000001
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|arpa)$/.test(host)) return null;
  if (u.href.length > 2000) return null;
  u.hash = '';
  return u.href;
}

export const FEED_MAX_BYTES = 5 * 1024 * 1024;

// The feed's text: https only, public hosts only (every redirect checked too),
// at most 5 MB read (the rest of a bigger feed is left), and given up after 8 seconds.
// Do the first two episodes go from newer to older? (Unknown dates: yes, the usual order.)
function listsNewestFirst(xml) {
  const dates = [];
  for (let i = xml.indexOf('<pubDate>', Math.max(0, xml.indexOf('<item'))); i >= 0 && dates.length < 2; i = xml.indexOf('<pubDate>', i + 9)) {
    dates.push(Date.parse(xml.slice(i + 9, xml.indexOf('<', i + 9))));
  }
  return !(dates.length === 2 && dates[0] < dates[1]);
}

export async function fetchFeed(fetch, raw, { timeoutMs = 8000, maxBytes = FEED_MAX_BYTES, checkHost = null, stopAfter = 0 } = {}) {
  let url = publicFeedUrl(raw);
  if (!url) throw Object.assign(new Error('That feed address is not allowed'), { status: 400 });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res;
    for (let hop = 0; ; hop++) {
      if (checkHost && !(await checkHost(new URL(url).hostname))) throw Object.assign(new Error('That feed address is not allowed'), { status: 400 });
      res = await fetch(url, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5', 'User-Agent': 'Neevora/1.0 (podcast player)' },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        if (hop >= 5) throw Object.assign(new Error('The feed moved too many times'), { status: 502 });
        url = publicFeedUrl(new URL(res.headers.get('location'), url).href);
        if (!url) throw Object.assign(new Error('The feed moved somewhere not allowed'), { status: 400 });
        continue;
      }
      break;
    }
    if (!res.ok) throw Object.assign(new Error(res.status === 404 || res.status === 410 ? 'This podcast feed no longer exists' : `The podcast's site answered ${res.status}`), { status: 502 });
    if (!res.body) return { url, xml: (await res.text()).slice(0, maxBytes), truncated: false };
    // Never more than maxBytes: a bigger feed (big shows reach 8 MB) is cut
    // there. Feeds list their newest episodes first, and parseFeed reads only
    // whole episodes, so the newest ones are still all there.
    // stopAfter: with that many whole episodes read from a feed that lists its
    // newest first, the rest isn't needed (less work for the cloud worker).
    // The pieces are kept apart and joined once at the end, and only each new
    // piece is searched: searching the growing whole after every small piece
    // (sites send 1–16 KB at a time) cost the cloud worker a second of work
    // on big feeds, and Cloudflare stops a worker that works that long.
    const reader = res.body.getReader();
    const dec = new TextDecoder('utf-8');
    const pieces = [];
    let tail = ''; // the end of the last piece, for an </item> split between two
    let size = 0;
    let truncated = false;
    let items = 0;
    let newestFirst = null;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = maxBytes - size;
      const part = value.byteLength >= room ? value.subarray(0, room) : value;
      size += part.byteLength;
      const piece = dec.decode(part, { stream: true });
      pieces.push(piece);
      if (size >= maxBytes) {
        truncated = true;
        break;
      }
      if (stopAfter) {
        const look = tail + piece;
        for (let i = look.indexOf('</item>'); i >= 0; i = look.indexOf('</item>', i + 7)) items++;
        tail = look.slice(-6); // shorter than "</item>", so never counted twice
        if (items >= 2 && newestFirst === null) newestFirst = listsNewestFirst(pieces.join(''));
        if (items >= stopAfter && newestFirst) {
          truncated = true;
          break;
        }
      }
    }
    if (truncated) reader.cancel().catch(() => {});
    pieces.push(dec.decode());
    return { url, xml: pieces.join(''), truncated };
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(new Error("The podcast's site took too long to answer"), { status: 504 });
    if (!e.status) throw Object.assign(new Error("Couldn't reach the podcast's site"), { status: 502 });
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- Apple's free podcast directory ---------- */

const ITUNES = 'https://itunes.apple.com';
const CHARTS = 'https://rss.marketingtools.apple.com/api/v2';
const big = (url, size = 600) => (url ? url.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/, `/${size}x${size}bb.$2`) : null);

const fromApple = (r) => ({
  id: String(r.collectionId || r.trackId),
  title: r.collectionName || r.trackName || 'Podcast',
  author: r.artistName || '',
  artwork: big(r.artworkUrl600 || r.artworkUrl100),
  feed: r.feedUrl || null,
  genre: r.primaryGenreName || '',
  count: r.trackCount || 0,
});

export function createDirectory({ fetch }) {
  const memo = new Map();
  async function cached(key, ttl, fn) {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.t < ttl) return hit.v;
    const v = await fn();
    memo.set(key, { t: Date.now(), v });
    if (memo.size > 200) memo.delete(memo.keys().next().value);
    return v;
  }
  async function json(url) {
    let r = await fetch(url, { headers: { Accept: 'application/json' } });
    // Apple's chart service has short hiccups (504): one more try.
    if (r.status >= 500) {
      await new Promise((ok) => setTimeout(ok, 800));
      r = await fetch(url, { headers: { Accept: 'application/json' } });
    }
    if (!r.ok) throw Object.assign(new Error(r.status === 403 || r.status === 429 ? 'The podcast directory is busy. Please try again in a minute.' : 'The podcast directory is unavailable right now'), { status: 502 });
    return r.json();
  }
  const cc = (country) => (/^[a-z]{2}$/.test(country || '') ? country : 'in');

  // Top shows in a country (Apple Podcasts' chart). No feed addresses here:
  // lookup() finds a show's feed when it's opened.
  function top(country = 'in', limit = 50) {
    const c = cc(country);
    return cached(`top:${c}`, 6 * HOUR, async () => {
      try {
        const d = await json(`${CHARTS}/${c}/podcasts/top/${Math.min(100, limit)}/podcasts.json`);
        const list = (d.feed?.results || []).map((r) => ({
          id: String(r.id),
          title: r.name,
          author: r.artistName || '',
          artwork: big(r.artworkUrl100),
          feed: null,
          genre: r.genres?.[0]?.name || '',
        }));
        if (list.length) return list;
      } catch {
        /* the chart service refuses some servers: Apple's older chart below */
      }
      // iTunes' older chart (answers browsers directly too).
      const d = await json(`${ITUNES}/${c}/rss/toppodcasts/limit=${Math.min(100, limit)}/json`);
      const label = (x) => x?.label || '';
      return [].concat(d.feed?.entry || []).map((e) => ({
        id: String(e.id?.attributes?.['im:id'] || ''),
        title: label(e['im:name']),
        author: label(e['im:artist']),
        artwork: big([].concat(e['im:image'] || []).pop()?.label || null),
        feed: null,
        genre: e.category?.attributes?.label || '',
      })).filter((x) => /^\d+$/.test(x.id) && x.title);
    });
  }

  function search(term, country = 'in', limit = 25) {
    const q = String(term || '').trim().slice(0, 100);
    if (!q) return Promise.resolve([]);
    const c = cc(country);
    return cached(`q:${c}:${q.toLowerCase()}`, HOUR, async () => {
      const d = await json(`${ITUNES}/search?${new URLSearchParams({ media: 'podcast', entity: 'podcast', term: q, country: c.toUpperCase(), limit: String(limit) })}`);
      return (d.results || []).filter((r) => r.feedUrl).map(fromApple);
    });
  }

  function lookup(id, country = 'in') {
    if (!/^\d{1,15}$/.test(String(id || ''))) return Promise.resolve(null);
    const c = cc(country);
    return cached(`id:${id}`, 24 * HOUR, async () => {
      const d = await json(`${ITUNES}/lookup?${new URLSearchParams({ id: String(id), entity: 'podcast', country: c.toUpperCase() })}`);
      const r = (d.results || []).find((x) => x.feedUrl);
      return r ? fromApple(r) : null;
    });
  }

  return { top, search, lookup };
}
