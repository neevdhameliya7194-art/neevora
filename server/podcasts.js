// Podcasts & talks for the PC server (the logic lives in core/podcasts.js and
// core/talks.js, shared with the phone and the cloud worker).
import dns from 'node:dns';
import net from 'node:net';
import { createDirectory, fetchFeed, hash16, parseFeed, publicFeedUrl } from '../core/podcasts.js';
import { createTalks, TALK_CATEGORIES } from '../core/talks.js';
import { diskCache } from './disk-cache.js';

export { TALK_CATEGORIES };
export const directory = createDirectory({ fetch });
export const talks = createTalks({ fetch, cache: diskCache('yttalks.json'), key: () => process.env.YOUTUBE_API_KEY });

// A feed's site must be on the public internet (not this PC or the home network).
function privateIp(ip) {
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
    return v === '::1' || v === '::' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
async function publicHost(host) {
  try {
    const all = await dns.promises.lookup(host, { all: true });
    return all.length > 0 && all.every((r) => !privateIp(r.address));
  } catch {
    return false;
  }
}

const HOUR = 60 * 60 * 1000;
const feeds = new Map(); // url -> { t, v }

// GET /api/podcasts/feed?url=&id=
export async function podcastFeed(raw, id) {
  const url = publicFeedUrl(raw);
  if (!url) throw Object.assign(new Error('That feed address is not allowed'), { status: 400 });
  const k = hash16(url);
  const hit = feeds.get(k);
  let data = hit && Date.now() - hit.t < HOUR ? hit.v : null;
  if (!data) {
    try {
      const { xml } = await fetchFeed(fetch, url, { checkHost: publicHost });
      data = parseFeed(xml, { feed: url });
      feeds.set(k, { t: Date.now(), v: data });
      if (feeds.size > 100) feeds.delete(feeds.keys().next().value);
    } catch (e) {
      if (!hit) throw e;
      data = hit.v;
    }
  }
  if (id && data.podcast.id !== id) data = { podcast: { ...data.podcast, id }, episodes: data.episodes.map((e) => ({ ...e, podcastId: id })) };
  return data;
}
