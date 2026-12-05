// AI help with lyrics, on Cloudflare's own AI (Workers AI, free daily allowance).
// Every answer is kept, so each song costs the allowance only once for everyone.
//
//   POST /ai/meaning  { id, title, artist, lines[] }  -> { summary, groups: [{ from, to, meaning }] }
//        What every few lines mean, in plain English (never the lyrics themselves).
//   POST /ai/lyrics   { id, title, duration }          -> { versions: [{ synced, plain, script, ai: true }] }
//        Timed lyrics written from a song's own audio, for songs nobody has
//        written lyrics for. Only songs whose audio Neevora may use: free songs on
//        Audius and Community songs (never YouTube).
//   POST /ai/find     { line }                         -> { songs: [{ title, artist, checked }] }
//        A song from a remembered line of its lyrics (findsong.js).
import { findSong } from './findsong.js';
import { withinBudget } from './guard.js';

// New AI answers per device per day (answers already kept cost nothing), so one
// device can't use up the free daily AI allowance for everyone.
const DEVICE_AI_RUNS = 30;
const busy = () => fail(429, "You've used today's AI answers. They'll be back tomorrow.");

const MEANING_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const MEANING_BACKUP = '@cf/meta/llama-3.1-8b-instruct-fp8';
const SPEECH_MODEL = '@cf/openai/whisper-large-v3-turbo';
const GROUP = 4; // lines per explained part
const MAX_LINES = 160;
const MAX_AUDIO = 20 * 1024 * 1024;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
const fail = (status, error) => json(status, { error });
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

async function hashOf(text) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(b)].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('');
}

// The model's answer, as JSON (it sometimes wraps it in words or ``` fences).
function parseJson(text) {
  const s = String(text || '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(s.slice(a, b + 1));
  } catch {
    return null;
  }
}

async function explain(env, { title, artist, groups }) {
  const numbered = groups.map((g, i) => `[${i + 1}]\n${g.lines.join('\n')}`).join('\n\n');
  const messages = [
    {
      role: 'system',
      content:
        'You explain song lyrics to listeners in simple, warm English. For each numbered part, write one or two short sentences on what those lines mean: the feeling, the situation, and any poetic, cultural or film reference. Explain in your own words; do not repeat, quote or translate the lyrics line by line. If the lyrics are in Hindi, Punjabi, Urdu, Gujarati or another language, still explain in English. Also write a one-sentence summary of the whole song. Reply with JSON only, exactly like {"summary": "...", "parts": [{"n": 1, "meaning": "..."}]}.',
    },
    { role: 'user', content: `Song: "${title}" by ${artist || 'unknown artist'}\n\n${numbered}` },
  ];
  for (const model of [MEANING_MODEL, MEANING_BACKUP]) {
    try {
      const r = await env.AI.run(model, { messages, max_tokens: 2600, temperature: 0.3 });
      const out = typeof r?.response === 'object' ? r.response : parseJson(r?.response);
      if (out?.parts?.length) return out;
    } catch (e) {
      console.log('[neevora ai]', model, e.message);
    }
  }
  return null;
}

async function meaning(req, env, cache, gate) {
  const b = await req.json().catch(() => ({}));
  const id = clean(b.id, 60);
  const lines = (Array.isArray(b.lines) ? b.lines : [])
    .map((l) => clean(l, 200))
    .filter((l) => l && l !== '♪')
    .slice(0, MAX_LINES);
  if (!id || lines.length < 2) return fail(400, 'No lyrics to explain');
  const title = clean(b.title, 160);
  const artist = clean(b.artist, 160);
  // The title and artist go into the AI's instructions, so they're part of the
  // saved answer's key too: a made-up title can't plant an answer others see.
  const key = `m:${id}:${await hashOf([title, artist, ...lines].join('\n'))}`;
  const hit = await cache.get(key);
  if (hit) return json(200, hit);
  if (!(await gate())) return busy();
  // Parts of a few lines each (the line numbers let the app place each meaning).
  const groups = [];
  for (let i = 0; i < lines.length; i += GROUP) groups.push({ from: i, to: Math.min(lines.length, i + GROUP) - 1, lines: lines.slice(i, i + GROUP) });
  const out = await explain(env, { title, artist, groups });
  if (!out) return fail(503, "Couldn't explain this song right now. Try again later.");
  const result = {
    summary: clean(out.summary, 400),
    groups: groups.map((g, i) => ({ from: g.from, to: g.to, meaning: clean(out.parts.find((p) => Number(p.n) === i + 1)?.meaning, 500) })).filter((g) => g.meaning),
    model: 'ai',
  };
  await cache.set(key, result);
  return json(200, result);
}

// mm:ss.xx
const stamp = (sec) => {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `[${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(2).padStart(5, '0')}]`;
};

async function audioFor(env, id) {
  if (id.startsWith('aud:')) {
    const res = await fetch(`https://api.audius.co/v1/tracks/${encodeURIComponent(id.slice(4))}/stream?app_name=NEEVORA`, { redirect: 'follow' });
    if (!res.ok) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_AUDIO) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength <= MAX_AUDIO ? buf : null;
  }
  if (id.startsWith('com:')) {
    const buf = await env.MEDIA.get('song:' + id.slice(4), { type: 'arrayBuffer' });
    return buf && buf.byteLength <= MAX_AUDIO ? buf : null;
  }
  return null;
}

function base64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function lyrics(req, env, cache, gate) {
  const b = await req.json().catch(() => ({}));
  const id = clean(b.id, 60);
  if (!/^(aud:[\w-]{1,40}|com:[a-f0-9]{12})$/.test(id)) return fail(400, 'Only free Audius and Community songs can get AI lyrics');
  const duration = Number(b.duration) || 0;
  if (duration > 9 * 60 * 1000) return fail(400, 'Song too long for AI lyrics');
  const key = 'l:' + id;
  const hit = await cache.get(key);
  if (hit) return json(200, hit);
  if (!(await gate())) return busy();
  const audio = await audioFor(env, id);
  if (!audio) return fail(404, "Couldn't get this song's audio");
  let r;
  try {
    r = await env.AI.run(SPEECH_MODEL, { audio: base64(audio), vad_filter: true });
  } catch (e) {
    console.log('[neevora ai lyrics]', e.message);
    return fail(503, "Couldn't write lyrics for this song right now");
  }
  const segs = (r?.segments || []).filter((s) => clean(s.text, 300).length > 1);
  const words = segs.reduce((n, s) => n + clean(s.text, 300).split(/\s+/).length, 0);
  // Mostly music with a few stray words: call it instrumental.
  const result =
    words < 12
      ? { versions: [], instrumental: true, ai: true }
      : {
          versions: [
            {
              id: 'ai',
              script: /[ऀ-ॿ]/.test(segs.map((s) => s.text).join(' ')) ? 'native' : 'latin',
              synced: segs.map((s) => `${stamp(s.start)} ${clean(s.text, 300)}`).join('\n'),
              plain: segs.map((s) => clean(s.text, 300)).join('\n'),
              duration: Math.round(duration / 1000),
              ai: true,
            },
          ],
          instrumental: false,
          ai: true,
        };
  await cache.set(key, result);
  return json(200, result);
}

export async function ai(req, env, parts, allowed, device, cache) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Viewer' } });
  if (req.method !== 'POST') return fail(405, 'Not allowed');
  if (!env.AI) return fail(503, 'AI is not available right now');
  if (!(await allowed(env, device, 'ai', 40, 3600 * 1000))) return fail(429, 'Too many requests. Please wait a little.');
  const gate = () => withinBudget(env.DB, 'ai', device, 1, DEVICE_AI_RUNS).catch(() => true);
  if (parts[1] === 'meaning') return meaning(req, env, cache, gate);
  if (parts[1] === 'lyrics') return lyrics(req, env, cache, gate);
  if (parts[1] === 'find' && !(await gate())) return busy();
  if (parts[1] === 'find') return findSong(req, env, cache, { json, fail, clean, hashOf, parseJson, models: [MEANING_MODEL, MEANING_BACKUP] });
  return fail(404, 'Unknown endpoint');
}
