// Open podcasts for the website: the cloud reads a podcast's RSS feed (the
// browser can't: most feed sites don't allow cross-site reading) and answers
// with its episodes. The Android app reads feeds itself.
//
//   GET /podcast/feed?url=<https feed>[&id=<Apple id>]
//       -> { podcast: {id,title,author,artwork,feed,description}, episodes: [track…] }
//
// Public https sites only, 5 MB at most (and no more than the newest 100
// episodes of a long feed), 8 seconds at most; the answer is kept
// in the cache table; after an hour the copy still answers at once while a
// new one is read in the background (and stays if the site is down).
import { fetchFeed, hash16, parseFeed, publicFeedUrl } from '../../core/podcasts.js';
import { withinBudget } from './guard.js';

const HOUR = 60 * 60 * 1000;
const FEED_BYTES_PER_DAY = 10 * 1024 * 1024;

export async function podcastFeed(req, env, q, { json, fail, device, ctx }) {
  if (req.method !== 'GET') return fail(405, 'Only reading is allowed');
  const url = publicFeedUrl(q.get('url'));
  if (!url) return fail(400, 'That feed address is not allowed');
  const id = /^(\d{1,15}|[a-f0-9]{16})$/.test(q.get('id') || '') ? q.get('id') : null;
  const k = 'podfeed:' + hash16(url);

  let hit = null;
  try {
    hit = await env.DB.prepare('SELECT v, t FROM cache WHERE k = ?').bind(k).first();
  } catch {
    hit = null; // a database problem must not stop podcasts
  }

  // Reads the feed from its site and keeps a copy for everyone.
  const refresh = async () => {
    // The newest 100 episodes are plenty here, and reading an 8 MB feed to the
    // end would use more than the worker's few milliseconds of work.
    const { xml } = await fetchFeed(fetch, url, { stopAfter: 100 });
    const fresh = parseFeed(xml, { feed: url });
    // Kept for others too, within a daily amount per network (so nobody can
    // fill the free database with made-up feeds); past that it's just not kept.
    // Copies unused for 3 days are cleared now and then.
    const v = JSON.stringify(fresh);
    if (await withinBudget(env.DB, 'podfeed-bytes', device, v.length, FEED_BYTES_PER_DAY).catch(() => false)) {
      await env.DB.prepare('INSERT OR REPLACE INTO cache (k, v, t) VALUES (?, ?, ?)').bind(k, v, Date.now()).run().catch(() => {});
    }
    if (Math.random() < 0.05) await env.DB.prepare("DELETE FROM cache WHERE k LIKE 'podfeed:%' AND t < ?").bind(Date.now() - 3 * 24 * HOUR).run().catch(() => {});
    return fresh;
  };

  let data = null;
  if (hit) {
    data = JSON.parse(hit.v);
    // An older copy answers at once; the new one is read after the answer is
    // sent, so a slow or very big feed never makes the listener wait or fail.
    if (Date.now() - hit.t >= HOUR) {
      if (ctx?.waitUntil) ctx.waitUntil(refresh().catch(() => {}));
      else data = await refresh().catch(() => data);
    }
  } else {
    try {
      data = await refresh();
    } catch (e) {
      return fail([400, 413, 422].includes(e.status) ? e.status : 502, e.message || "Couldn't read this podcast");
    }
  }
  if (id && data.podcast.id !== id) {
    data = { podcast: { ...data.podcast, id }, episodes: data.episodes.map((e) => ({ ...e, podcastId: id })) };
  }
  return json(200, data);
}
