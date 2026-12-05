// The Neevora leaderboard: who listened most this week, this month, this year
// or ever, from the plays the app already sends (minutes = the seconds of each
// play). Only a first name and last initial are shown; never the viewer ID,
// age or email.
//
// Who is on it: signed-in profiles of everyone 13 or older, unless they turned
// it off in the app; under-13s only if they turned it on themselves.
//
//   GET  /board?period=week|month|year|all[&year=YYYY]   (x-viewer: your ID; year: a past year, for Wrapped)
//        -> { period, total, top: [{ rank, name, minutes, plays, songs, artist, me }], me: { rank, minutes, plays, percentile, topShare, shown } }
//   POST /board/me { show: true|false }      (x-viewer: your ID)

const PERIODS = { week: 7, month: 30, year: 365, all: 0 };
const TOP = 50;

// "Neev Shah" -> "Neev S."
export function shortName(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'Listener';
  const first = words[0].slice(0, 18);
  return words.length > 1 ? `${first} ${words[words.length - 1][0].toUpperCase()}.` : first;
}

// [from, to) as ISO times. Plays are never counted from the future (a wrong phone clock).
function range(period, year) {
  const nowIso = new Date().toISOString();
  const days = PERIODS[period];
  if (!days) return ['0000', nowIso];
  if (period === 'year') {
    const now = new Date().getUTCFullYear();
    const y = year >= 2024 && year <= now ? year : now;
    return [new Date(Date.UTC(y, 0, 1)).toISOString(), y === now ? nowIso : new Date(Date.UTC(y + 1, 0, 1)).toISOString()];
  }
  return [new Date(Date.now() - days * 86400000).toISOString(), nowIso];
}

const CACHE_MS = 10 * 60 * 1000;
const cacheKey = (period, year) => `board:${period}:${period === 'year' ? year || 'now' : ''}`;

// Everyone's totals for a period, worked out at most every 10 minutes (reading
// every play on each visit would use up the free database allowance).
async function standings(env, period, year) {
  const key = cacheKey(period, year);
  const hit = await env.DB.prepare('SELECT v, t FROM cache WHERE k = ?').bind(key).first();
  if (hit && Date.now() - hit.t < CACHE_MS) return JSON.parse(hit.v);

  const [from, to] = range(period, year);
  const { results } = await env.DB.prepare(
    `SELECT p.viewer, v.name, v.age, b.show,
            COALESCE(SUM(p.seconds), 0) AS secs, COUNT(*) AS plays, COUNT(DISTINCT p.track_id) AS songs
       FROM plays p
       JOIN viewers v ON v.id = p.viewer
       LEFT JOIN board b ON b.viewer = p.viewer
      WHERE p.at >= ? AND p.at < ?
        -- Only profiles tied to a sign-in account (a made-up profile can't join).
        AND EXISTS (SELECT 1 FROM accounts a WHERE a.viewer = p.viewer)
      GROUP BY p.viewer
      ORDER BY secs DESC`,
  )
    .bind(from, to)
    .all();

  const visible = (r) => (r.show == null ? Number(r.age) >= 13 : r.show === 1);
  const rows = results.filter((r) => r.secs >= 60).map((r) => ({ viewer: r.viewer, name: shortName(r.name), secs: r.secs, plays: r.plays, songs: r.songs, shown: visible(r) }));
  const top = rows.filter((r) => r.shown).slice(0, TOP);

  // Each top listener's most played artist in the period.
  const artists = new Map();
  if (top.length) {
    const marks = top.map(() => '?').join(',');
    const { results: arts } = await env.DB.prepare(
      `SELECT viewer, artist, COUNT(*) AS n FROM plays
        WHERE at >= ? AND at < ? AND viewer IN (${marks}) AND artist IS NOT NULL AND artist != ''
        GROUP BY viewer, artist`,
    )
      .bind(from, to, ...top.map((r) => r.viewer))
      .all();
    for (const a of arts) {
      const name = String(a.artist).split(/,|&| x | feat\.?/i)[0].trim();
      const old = artists.get(a.viewer);
      if (!old || a.n > old.n) artists.set(a.viewer, { name, n: a.n });
    }
  }
  for (const r of top) r.artist = artists.get(r.viewer)?.name || '';

  await env.DB.prepare('INSERT INTO cache (k, v, t) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, t = excluded.t')
    .bind(key, JSON.stringify(rows), Date.now())
    .run();
  return rows;
}

// Someone changed whether they're shown: work the lists out again.
// Clears the cached standings (someone hid themselves, or deleted their profile).
export const forget = (env) => env.DB.prepare("DELETE FROM cache WHERE k LIKE 'board:%'").run();

export async function board(req, env, parts, { json, fail, isId, body, knownViewer }) {
  const viewer = req.headers.get('x-viewer');
  // Only listeners with a Neevora profile can see the leaderboard.
  if (!(await knownViewer(env, viewer))) return fail(401, 'Please make a Neevora profile first');

  if (parts[1] === 'me' && req.method === 'POST') {
    const b = await body(req);
    await env.DB.prepare('INSERT INTO board (viewer, show) VALUES (?, ?) ON CONFLICT(viewer) DO UPDATE SET show = excluded.show')
      .bind(viewer, b.show ? 1 : 0)
      .run();
    await forget(env);
    return json(200, { ok: true, show: Boolean(b.show) });
  }

  if (parts.length > 1 || req.method !== 'GET') return fail(404, 'Not found');
  const url = new URL(req.url);
  const period = PERIODS[url.searchParams.get('period')] !== undefined ? url.searchParams.get('period') : 'week';
  const year = Number(url.searchParams.get('year')) || 0;
  const rows = await standings(env, period, year);
  const shown = rows.filter((r) => r.shown);

  const out = shown.slice(0, TOP).map((r, i) => ({
    rank: i + 1,
    name: r.name,
    minutes: Math.round(r.secs / 60),
    plays: r.plays,
    songs: r.songs,
    artist: r.artist || '',
    me: r.viewer === viewer,
  }));

  const pref = await env.DB.prepare('SELECT show FROM board WHERE viewer = ?').bind(viewer).first();
  const v = await env.DB.prepare('SELECT age FROM viewers WHERE id = ?').bind(viewer).first();
  const onBoard = pref ? pref.show === 1 : Number(v?.age) >= 13;
  const i = rows.findIndex((r) => r.viewer === viewer);
  let me = { rank: null, minutes: 0, plays: 0, songs: 0, percentile: 0, topShare: null, shown: onBoard };
  if (i >= 0) {
    const r = rows[i];
    me = {
      rank: shown.findIndex((x) => x.viewer === viewer) + 1 || null,
      minutes: Math.round(r.secs / 60),
      plays: r.plays,
      songs: r.songs,
      // You listened more than this share of the other listeners (everyone counts here, shown or not).
      percentile: rows.length > 1 ? Math.round(((rows.length - 1 - i) / (rows.length - 1)) * 100) : null,
      // You're in the top this-many percent of listeners.
      topShare: Math.ceil(((i + 1) / rows.length) * 100),
      shown: onBoard,
    };
  }
  return json(200, { period, total: rows.length, top: out, me });
}
