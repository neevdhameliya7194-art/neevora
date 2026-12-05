// Time-synced lyrics from LRCLIB (lrclib.net): free, open, no key needed.
// LRCLIB times each *line*; Neevora spreads that time across the words.
// When a song has versions in two scripts (e.g. Hindi in Devanagari and in
// English letters), both are returned so the listener can choose.
// Shared by the PC server and the Android app:
//   createLyrics({ fetch, cache })  cache: { get(key), set(key, value) } (may be async)
//
// Getting the right words in the right language:
//  - several searches (exact; title + artist; title alone, checked against
//    every credited artist; free text), because LRCLIB often files a film song
//    under its singer while the catalog lists the composer first;
//  - the length must match, so a remix's or another song's words don't show;
//  - the writing must suit the song's language: a Hindi film song gets
//    Devanagari or English letters, never Gurmukhi or Urdu script, and an
//    English translation of an Indian song is left out.
import { fit } from './fuzzy.js';

const API = 'https://lrclib.net/api';
const HEADERS = { 'User-Agent': 'Neevora/1.0 (personal music app)', Accept: 'application/json' };
const VERSION = 'v3'; // cache key prefix: answers from older, less careful searches are ignored

const cleanTitle = (t) =>
  String(t || '')
    .replace(/\((from|From|FROM)\s[^)]*\)/g, '')
    .replace(/\s+-\s+From\s+".*$/i, '')
    .replace(/\((feat|ft|featuring|with)\.?\s[^)]*\)/gi, '')
    .replace(/\s+(feat|ft)\.\s.*$/i, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+-\s+(\d{4}\s+)?(Remaster(ed)?|Single|Radio Edit)[^-]*$/i, '')
    .replace(/\s+(Coke Studio Bharat|Coke Studio)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
// A re-made version of a song (remix, lofi, slowed, live, cover ...) has the
// original's words. Not "reprise" or "mashup": those often change the words.
const TAGS = 'remix|re-mix|mix|lo-?fi|flip|slowed|reverb|sped up|speed up|nightcore|8d|version|edit|rework|bootleg|unplugged|acoustic|cover|live|extended|club|vip|chill|refix|bass boosted|piano|instrumental|synthwave|trap|drill|house|techno|edm|dubstep|retro|jazz|orchestral|cinematic|sad|female|male|duet';
const TAGGED_PART = new RegExp(`\\s*[(\\[][^)\\]]*\\b(?:${TAGS})\\b[^)\\]]*[)\\]]`, 'gi');
const TAGGED_TAIL = new RegExp(`\\s+[-–—|:]\\s+[^-–—|:]*\\b(?:${TAGS})\\b.*$`, 'i');
const IS_TAGGED = new RegExp(`\\b(?:${TAGS})\\b`, 'i');
// The original song's title, for a re-made version; null for anything else.
const HAS_TAGGED_PART = new RegExp(TAGGED_PART.source, 'i');
function originalTitle(title) {
  const raw = String(title || '').replace(/\((from|From|FROM)\s[^)]*\)/g, '');
  if (/instrumental|karaoke/i.test(raw)) return null; // no words to show
  if (!HAS_TAGGED_PART.test(raw) && !TAGGED_TAIL.test(raw)) return null; // not a re-made version
  return cleanTitle(raw.replace(TAGGED_PART, ' ').replace(TAGGED_TAIL, '')) || null;
}

const norm = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const artistsOf = (a) =>
  String(a || '')
    .split(/,|&| x | and | feat\.?| ft\.?|\bwith\b/i)
    .map((s) => norm(s))
    .filter((s) => s.length >= 2);

/* ---------- Which writing (script) the lyrics use ---------- */

const SCRIPTS = ['Latin', 'Devanagari', 'Gurmukhi', 'Gujarati', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Oriya', 'Arabic', 'Cyrillic', 'Hangul', 'Hiragana', 'Katakana', 'Han', 'Thai', 'Greek', 'Hebrew'];
const SCRIPT_RE = Object.fromEntries(SCRIPTS.map((s) => [s, new RegExp(`\\p{Script=${s}}`, 'u')]));
function mainScript(text) {
  const counts = {};
  for (const ch of String(text || '').replace(/\[[^\]]*\]|<[^>]*>/g, '')) {
    if (!/\p{L}/u.test(ch)) continue;
    const s = SCRIPTS.find((x) => SCRIPT_RE[x].test(ch)) || 'Other';
    counts[s] = (counts[s] || 0) + 1;
  }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return top ? top[0] : 'Latin';
}
// "latin" = written in English letters; "native" = Devanagari, Tamil, Gurmukhi...
const bucket = (script) => (script === 'Latin' ? 'latin' : 'native');

// Share of a text's letters written in its main script (1 = all of them).
function purity(text) {
  const main = mainScript(text);
  let all = 0;
  let same = 0;
  for (const ch of String(text || '').replace(/\[[^\]]*\]|<[^>]*>/g, '')) {
    if (!/\p{L}/u.test(ch)) continue;
    all++;
    if (main === 'Other' ? true : SCRIPT_RE[main]?.test(ch)) same++;
  }
  return all ? same / all : 1;
}

/* ---------- One script per song ----------
   Lyrics on LRCLIB are typed by listeners, and some mix scripts: a Hindi song
   with a few lines in Gurmukhi (Punjabi letters), or "Umm", "Ohh" in English
   letters. Devanagari and Gurmukhi share one layout (the Unicode blocks are
   0x100 apart), so a line in the other one is rewritten letter by letter into
   the song's main script. Interjections in English letters are written in
   the main script too; real English lines are left as they are. */
const GURMUKHI_ONLY = {
  'ੰ': 'ं', // tippi -> anusvara
  'ੵ': '्य', // yakash -> virama + ya
  'ੲ': 'इ', // iri (vowel carrier) -> i
  'ੳ': 'उ', // ura (vowel carrier) -> u
};
function gurmukhiToDevanagari(s) {
  return String(s)
    // Addak doubles the next consonant: ਪੱਕਾ -> पक्का
    .replace(/ੱ([ਕ-ਹਖ਼-ਫ਼])/g, (_, c) => {
      const d = String.fromCharCode(c.charCodeAt(0) - 0x100);
      return d + '्' + d;
    })
    .replace(/ੱ/g, '')
    .replace(/[਀-੿]/g, (ch) => GURMUKHI_ONLY[ch] || String.fromCharCode(ch.charCodeAt(0) - 0x100));
}
// Devanagari letters that Gurmukhi also has (the rest stay as they are).
const GURMUKHI_HAS = /^[ँ-ःअ-ऊएऐओ-नप-रलळवशसह़ा-ूेैो-्ख़-ड़फ़०-९]$/;
function devanagariToGurmukhi(s) {
  return String(s)
    .replace(/[ऀ-ॿ]/g, (ch) => (GURMUKHI_HAS.test(ch) ? String.fromCharCode(ch.charCodeAt(0) + 0x100) : ch))
    .replace(/ਂ/g, 'ੰ'); // anusvara -> tippi (the usual Punjabi spelling)
}
const SAYS = {
  Devanagari: { umm: 'उम्म', um: 'उम', hmm: 'हम्म', hm: 'हम', mmm: 'म्म्म', ohh: 'ओह', oh: 'ओह', ooh: 'ऊह', oo: 'ऊ', o: 'ओ', aa: 'आ', aaa: 'आआ', aah: 'आह', ah: 'आह', haaye: 'हाय', haye: 'हाय', hai: 'हाय', hey: 'हे', ho: 'हो', hoo: 'हू', na: 'ना', la: 'ला', ae: 'ए', ve: 'वे' },
  Gurmukhi: { umm: 'ਉੱਮ', hmm: 'ਹੰਮ', ohh: 'ਓਹ', oh: 'ਓਹ', o: 'ਓ', aa: 'ਆ', haaye: 'ਹਾਏ', haye: 'ਹਾਏ', hey: 'ਹੇ', ho: 'ਹੋ', ve: 'ਵੇ', ni: 'ਨੀ' },
};
// Only "sounds" (Umm, Ohh, Aa-aa, La la la), never real English words.
const SOUND = /^(?:u+m+|h+m+|m{2,}|o+h*|a+h*|ha+y+e*|hai|he+y|ho+|na|la|ae|ve|ni)$/i;
function soundsToScript(line, script) {
  const say = SAYS[script];
  if (!say) return line;
  const words = line.match(/[A-Za-z]+/g) || [];
  // Lines that are mostly English (a real English verse) stay as written.
  if (words.length && !words.every((w) => SOUND.test(w))) return line;
  return line.replace(/[A-Za-z]+/g, (w) => {
    const k = w.toLowerCase();
    if (say[k]) return say[k];
    const base = k.replace(/(.)\1+$/, '$1$1'); // "ummm" -> "umm", "ohhh" -> "ohh"
    return say[base] || say[k.replace(/(.)\1+/g, '$1')] || w;
  });
}
// Rewrite every line of an LRC or plain text into the song's main script.
function oneScript(text, main) {
  if (!text || (main !== 'Devanagari' && main !== 'Gurmukhi')) return text;
  return String(text)
    .split('\n')
    .map((raw) => {
      const time = raw.match(/^\s*(?:\[\d+:\d+(?:\.\d+)?\])+\s*/)?.[0] || '';
      let line = raw.slice(time.length);
      if (main === 'Devanagari' && /[਀-੿]/.test(line)) line = gurmukhiToDevanagari(line);
      if (main === 'Gurmukhi' && /[ऀ-ॿ]/.test(line)) line = devanagariToGurmukhi(line);
      return time + soundsToScript(line, main);
    })
    .join('\n');
}
// A version as shown: one script throughout. Safe to run twice (answers saved
// before this existed are tidied when read back).
export function tidyVersion(v) {
  if (!v || v.script !== 'native') return v;
  const main = v.writing || mainScript(v.synced || v.plain);
  return { ...v, synced: oneScript(v.synced, main), plain: oneScript(v.plain, main) };
}

// The song's language, from the catalog genre (only where the genre says it clearly).
const GENRE_LANG = {
  bollywood: 'hindi',
  filmi: 'hindi',
  ghazals: 'hindi',
  punjabi: 'punjabi',
  'punjabi pop': 'punjabi',
  tamil: 'tamil',
  telugu: 'telugu',
  kannada: 'kannada',
  malayalam: 'malayalam',
  marathi: 'marathi',
  gujarati: 'gujarati',
  bengali: 'bengali',
  bhojpuri: 'hindi',
  'k-pop': 'korean',
};
const LANG_SCRIPTS = {
  hindi: ['Devanagari', 'Latin'],
  punjabi: ['Gurmukhi', 'Latin', 'Devanagari'],
  tamil: ['Tamil', 'Latin'],
  telugu: ['Telugu', 'Latin'],
  kannada: ['Kannada', 'Latin'],
  malayalam: ['Malayalam', 'Latin'],
  marathi: ['Devanagari', 'Latin'],
  gujarati: ['Gujarati', 'Latin'],
  bengali: ['Bengali', 'Latin'],
  korean: ['Hangul', 'Latin'],
};
// Without a clear language: English letters and India's own scripts are fine,
// but not e.g. Cyrillic or Arabic words for a song whose title isn't written that way.
const COMMON = ['Latin', 'Devanagari', 'Gurmukhi', 'Gujarati', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Oriya'];

function allowedScripts({ title, artist, album, genre }) {
  const lang = GENRE_LANG[String(genre || '').toLowerCase()];
  const own = new Set([mainScript(title), mainScript(artist), mainScript(album)]);
  const base = lang ? LANG_SCRIPTS[lang] : COMMON;
  return { lang, scripts: new Set([...base, ...own]) };
}

// A translation into English of a song in an Indian language: mostly English
// little words ("the", "you", "my") and almost none of Hindi/Punjabi's.
const EN = new Set("the and you i to a my me is in it of that your be for on with all we what this love just so but are i'm can know not don't no when like do was are there they".split(' '));
const IN = new Set('hai hain main mai tu tum tera teri tere mera meri mere dil ke ki ka na ho ye yeh jo se ko bhi kya nahi nai sajna mahi ve ni di da de nu tainu mainu menu tenu oye haye ae aa raha rahi kar karke jaana jana pyaar pyar ishq yaar'.split(' '));
function looksTranslated(text) {
  const words = String(text || '').replace(/\[[^\]]*\]/g, ' ').toLowerCase().match(/[a-z']+/g) || [];
  if (words.length < 30) return false;
  const en = words.filter((w) => EN.has(w)).length / words.length;
  const ind = words.filter((w) => IN.has(w)).length / words.length;
  return en > 0.35 && ind < 0.04;
}

const stripTimes = (lrc) =>
  String(lrc || '')
    .split('\n')
    .map((l) => l.replace(/^\s*(\[\d+:\d+(?:\.\d+)?\])+\s*/, ''))
    .join('\n')
    .trim();

function toVersion(r, synced = true) {
  const text = r.syncedLyrics || r.plainLyrics || '';
  const script = mainScript(text);
  return tidyVersion({
    id: r.id,
    script: bucket(script),
    writing: script,
    synced: synced ? r.syncedLyrics || null : null,
    plain: stripTimes(r.plainLyrics || r.syncedLyrics) || null, // some entries have times typed into the plain text too
    duration: r.duration || 0,
  });
}

export function createLyrics({ fetch, cache }) {
  const inflight = new Map();

  async function getJSON(url, attempt = 1) {
    const res = await fetch(url, { headers: HEADERS });
    if (res.status === 404) return null;
    // Busy: wait a moment and try once more.
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1500));
      return getJSON(url, attempt + 1);
    }
    if (!res.ok) throw new Error(`Lyrics service error (${res.status})`);
    return res.json();
  }

  async function findLyrics({ id, title, artist, album, duration, genre }) {
    const key = `${VERSION}:${id}`;
    const hit = await cache.get(key);
    if (hit) return { ...hit, versions: (hit.versions || []).map(tidyVersion) };
    if (inflight.has(key)) return inflight.get(key);

    const job = (async () => {
      const secs = Math.round((Number(duration) || 0) / 1000);
      const name = cleanTitle(title);
      const credited = artistsOf(artist);
      const who = String(artist || '').split(/,|&| x | feat\.?| ft\.?/i)[0].trim();
      const { lang, scripts } = allowedScripts({ title, artist, album, genre });
      const candidates = new Map();
      const add = (list) => {
        for (const r of list || []) if (r?.id && !candidates.has(r.id)) candidates.set(r.id, r);
      };

      // Same song: one of its artists is credited, and the title matches.
      const sameSong = (r) => {
        const credit = norm(r.artistName);
        const byArtist = credit.length >= 2 && credited.some((a) => credit.includes(a) || a.includes(credit));
        const t = norm(cleanTitle(r.trackName || r.name || ''));
        const n = norm(name);
        return byArtist && (t === n || t.startsWith(n) || n.startsWith(t));
      };
      const fits = (r, slack = 4) => !secs || !r.duration || Math.abs(r.duration - secs) <= slack;
      const hasWords = (r) => !r.instrumental && (r.syncedLyrics || r.plainLyrics);
      const suits = (r) => {
        const text = r.syncedLyrics || r.plainLyrics || '';
        if (!scripts.has(mainScript(text))) return false; // e.g. Gurmukhi words for a Hindi film song
        if ((lang === 'hindi' || lang === 'punjabi') && mainScript(text) === 'Latin' && looksTranslated(text)) return false; // an English translation
        return true;
      };
      const good = () => [...candidates.values()].filter((r) => hasWords(r) && suits(r) && fits(r));

      // 1) Exact lookup by title, artist, album and length.
      add([await getJSON(`${API}/get?${new URLSearchParams({ track_name: name, artist_name: who, album_name: album || '', duration: String(secs) })}`).catch(() => null)]);
      // 2) Title + first artist, to find the other script too.
      add(await getJSON(`${API}/search?${new URLSearchParams({ track_name: name, artist_name: who })}`).catch(() => []));
      // 3) Title alone, kept only when one of the song's artists is credited
      //    (film songs are often filed under the singer, not the composer).
      let byTitle = [];
      if (good().length < 2) {
        byTitle = (await getJSON(`${API}/search?${new URLSearchParams({ track_name: name })}`).catch(() => [])) || [];
        add(byTitle.filter(sameSong));
      }
      // 4) Free text: title and the other artists.
      if (!good().length && credited.length > 1) {
        add(((await getJSON(`${API}/search?${new URLSearchParams({ q: `${name} ${credited.slice(1, 3).join(' ')}` })}`).catch(() => [])) || []).filter(sameSong));
      }

      // 5) Still nothing: a looser search. Songs from YouTube are often titled
      //    "Song - Film" and credited to a label's channel, and a song's name can
      //    be spelled differently ("Kesaria"/"Kesariya"). Accepted only when the
      //    name sounds the same (core/fuzzy.js) and the length matches to within
      //    3 seconds, so another song's words can't slip in.
      if (!good().length && secs) {
        const short = name.split(/\s+[-–—|:]\s+/)[0].trim() || name;
        const loose = (await getJSON(`${API}/search?${new URLSearchParams({ q: short })}`).catch(() => [])) || [];
        const close = loose.filter((r) => hasWords(r) && suits(r) && fits(r, 3) && fit(short, { title: cleanTitle(r.trackName || r.name || ''), artist: '' }) >= 0.9);
        add(close);
        if (close.length) close.forEach((r) => (r.loose = true));
      }

      const all = [...candidates.values()];
      const ranked = good().sort(
        (a, b) =>
          Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics) ||
          Number(sameSong(b)) - Number(sameSong(a)) ||
          // Written in one script throughout, rather than a mix.
          Number(purity(b.syncedLyrics || b.plainLyrics) >= 0.97) - Number(purity(a.syncedLyrics || a.plainLyrics) >= 0.97) ||
          Math.abs((a.duration || secs) - secs) - Math.abs((b.duration || secs) - secs),
      );

      // Best version in each kind of writing, synced ones first.
      const versions = [];
      for (const r of ranked) {
        const v = toVersion(r);
        if (!versions.some((x) => x.script === v.script)) versions.push(v);
        if (versions.length === 2) break;
      }
      // Nothing with the right length: the same song's words without timing
      // (a slightly different edit would make timed lines drift).
      if (!versions.length) {
        const near = all.filter((r) => hasWords(r) && suits(r) && sameSong(r) && fits(r, 20)).sort((a, b) => Math.abs(a.duration - secs) - Math.abs(b.duration - secs))[0];
        if (near) versions.push(toVersion(near, false));
      }
      // Still nothing: a traditional song (folk, garba, bhajan) recorded by another
      // singer has the same words. Only for an exact, distinctive title (3+ different
      // words, 12+ letters), and without
      // timing (their recording is paced differently).
      const words = norm(name).split(' ');
      if (!versions.length && new Set(words).size >= 3 && norm(name).replace(/ /g, '').length >= 12) {
        const other = byTitle.find((r) => hasWords(r) && suits(r) && norm(cleanTitle(r.trackName || r.name || '')) === norm(name));
        if (other) versions.push({ ...toVersion(other, false), from: String(other.artistName || '').slice(0, 80) });
      }

      // A remix, lofi, slowed or live version with no words of its own: the
      // original song's words, not timed (this version is paced differently).
      const base = !versions.length ? originalTitle(title) : null;
      if (base) {
        const found = [
          ...(((await getJSON(`${API}/search?${new URLSearchParams({ track_name: base, artist_name: who })}`).catch(() => [])) || [])),
          ...(((await getJSON(`${API}/search?${new URLSearchParams({ track_name: base })}`).catch(() => [])) || [])),
        ];
        const credit = (r) => {
          const c = norm(r.artistName);
          return c.length >= 2 && credited.some((a) => c.includes(a) || a.includes(c));
        };
        const sameTitle = (r) => norm(cleanTitle(r.trackName || r.name || '')) === norm(base);
        const originals = found
          .filter((r) => hasWords(r) && suits(r) && sameTitle(r) && credit(r))
          // The original itself rather than another remix; timed versions have the fullest words.
          .sort((a, b) => Number(IS_TAGGED.test(a.trackName || '')) - Number(IS_TAGGED.test(b.trackName || '')) || Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics));
        for (const r of originals) {
          const v = { ...toVersion(r, false), original: base };
          if (!versions.some((x) => x.script === v.script)) versions.push(v);
          if (versions.length === 2) break;
        }
      }

      // "Instrumental" only when the matching entry says so and nothing with words was found.
      const instrumental = !versions.length && all.some((r) => r.instrumental && fits(r, 2) && sameSong(r)) && !all.some(hasWords);
      const result = { versions, instrumental };
      // Remember songs with lyrics; re-check missing ones next time (they may be added).
      if (versions.length || instrumental) await cache.set(key, result);
      return result;
    })().finally(() => inflight.delete(key));

    inflight.set(key, job);
    return job;
  }

  return { findLyrics };
}
