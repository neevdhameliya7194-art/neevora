// "Which song goes like…": find a song from a remembered line of its lyrics.
// The AI suggests songs, and each one is checked against its real lyrics on
// LRCLIB (checked: true when the line is really in them). Only titles and
// artists come back, never lyrics.
//
//   POST /ai/find { line } -> { songs: [{ title, artist, checked }] }

const LRCLIB = 'https://lrclib.net/api';
const LRC_HEADERS = { 'User-Agent': 'Neevora/1.0 (personal music app)', Accept: 'application/json' };

// Words only, lower case, no Latin accents or punctuation (Hindi/Gujarati
// letters and their vowel signs are kept: they are "marks", \p{M}).
export const words = (t) =>
  String(t || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

// Loose spelling: "pyaar" ~ "pyar", "dil" ~ "dill".
const squash = (w) => w.replace(/(.)\1+/g, '$1').replace(/[aeiouy]/g, '') || w;

// How much of the remembered line is in these lyrics (0..1), in order, allowing a few slips.
export function lineScore(line, lyrics) {
  const want = words(line).map(squash);
  const have = words(lyrics).map(squash);
  if (!want.length || !have.length) return 0;
  let best = 0;
  for (let i = 0; i < have.length; i++) {
    if (have[i] !== want[0] && have[i] !== want[1]) continue;
    let j = have[i] === want[0] ? 0 : 1;
    let k = i;
    let hit = 0;
    while (j < want.length && k < have.length && k < i + want.length + 4) {
      if (have[k] === want[j]) {
        hit++;
        j++;
        k++;
      } else if (have[k + 1] === want[j]) k++;
      else j++;
    }
    best = Math.max(best, hit / want.length);
    if (best === 1) break;
  }
  return best;
}

async function search(params) {
  try {
    const r = await fetch(`${LRCLIB}/search?${new URLSearchParams(params)}`, { headers: LRC_HEADERS });
    if (!r.ok) return [];
    const list = await r.json();
    return Array.isArray(list) ? list.slice(0, 5) : [];
  } catch {
    return [];
  }
}

// The song's lyrics on LRCLIB: by title and main singer, else by title alone.
async function lyricsOf(title, artist) {
  const main = String(artist || '').split(/,|&| and | x | feat\.?/i)[0].trim();
  const a = await search({ q: `${title} ${main}`.trim() });
  return a.length ? a : search({ track_name: title });
}

export async function findSong(req, env, cache, { json, fail, clean, hashOf, parseJson, models }) {
  const b = await req.json().catch(() => ({}));
  const line = clean(b.line, 200);
  if (words(line).length < 3) return fail(400, 'Type at least a few words of the song');
  const key = 'find:' + (await hashOf(words(line).join(' ')));
  const hit = await cache.get(key);
  if (hit) return json(200, hit);

  const messages = [
    {
      role: 'system',
      content:
        'You identify songs from a remembered line of lyrics. The text is a line sung somewhere in the song (often not the title). It may be misspelt, half-remembered, or Hindi/Punjabi/Gujarati written in English letters. Suggest 5 different real, released songs that most likely contain this line, best first (Bollywood, Indian pop and international songs are all common). Reply with JSON only, exactly like {"songs": [{"title": "...", "artist": "..."}]}. Use the official song title and its main singer.',
    },
    { role: 'user', content: line },
  ];
  let guesses = [];
  for (const model of models) {
    try {
      const r = await env.AI.run(model, { messages, max_tokens: 500, temperature: 0.2 });
      const out = typeof r?.response === 'object' ? r.response : parseJson(r?.response);
      if (out?.songs?.length) {
        guesses = out.songs.filter((x) => x && x.title).slice(0, 5);
        break;
      }
    } catch (e) {
      console.log('[neevora ai find]', model, e.message);
    }
  }

  // Check each guess against its real lyrics.
  const checked = await Promise.all(
    guesses.map(async (g) => {
      const title = clean(g.title, 120);
      const artist = clean(g.artist, 120);
      let score = 0;
      for (const r of await lyricsOf(title, artist)) score = Math.max(score, lineScore(line, r.plainLyrics || r.syncedLyrics || ''));
      return { title, artist, score };
    }),
  );
  const any = checked.some((x) => x.score >= 0.6);
  const songs = checked
    .filter((x) => !any || x.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .map((x) => ({ title: x.title, artist: x.artist, checked: x.score >= 0.6 }));
  const result = { songs };
  if (any) await cache.set(key, result);
  return json(200, result);
}
