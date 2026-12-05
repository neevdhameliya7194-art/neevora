// Open podcasts for the website: the cloud reads a podcast's RSS feed (the
// browser can't: most feed sites don't allow cross-site reading) and answers
// with its episodes. The Android app reads feeds itself.
//
//   GET /podcast/feed?url=<https feed>[&id=<Apple id>]
//       -> { podcast: {id,title,author,artwork,feed,description}, episodes: [track…] }
//
// Public https sites only, 5 MB at most (and no more than the newest 100
// episodes of a long feed), 8 seconds at most; the answer is kept
// in the cache table for an hour (an older copy is used when the site is down).
import { fetchFeed, hash16, parseFeed, publicFeedUrl } from '../../core/podcasts.js';

const HOUR = 60 * 60 * 1000;

export async function podcastFeed(req, env, q, { json, fail }) {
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
  let data = hit && Date.now() - hit.t < HOUR ? JSON.parse(hit.v) : null;
  if (!data) {
    try {
      // The newest 100 episodes are plenty here, and reading an 8 MB feed to the
      // end would use more than the worker's few milliseconds of work.
      const { xml } = await fetchFeed(fetch, url, { stopAfter: 100 });
      data = parseFeed(xml, { feed: url });
      await env.DB.prepare('INSERT OR REPLACE INTO cache (k, v, t) VALUES (?, ?, ?)').bind(k, JSON.stringify(data), Date.now()).run().catch(() => {});
    } catch (e) {
      // The site is down for now: the last copy is better than nothing.
      if (hit) data = JSON.parse(hit.v);
      else return fail([400, 413, 422].includes(e.status) ? e.status : 502, e.message || "Couldn't read this podcast");
    }
  }
  if (id && data.podcast.id !== id) {
    data = { podcast: { ...data.podcast, id }, episodes: data.episodes.map((e) => ({ ...e, podcastId: id })) };
  }
  return json(200, data);
}
