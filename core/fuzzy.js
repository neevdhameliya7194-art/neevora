// Spelling-tolerant matching for search: "kesaria arjit", "sattranga",
// "jhume jo pathan", "shap of yu ed sheran" should still find the song.
// Knows the usual Hinglish spelling swaps (aa/a, ee/i, oo/u, doubled letters,
// a dropped "h" in jh/kh/bh…) and small typos (one or two letters).

// Words people add that aren't part of a song's name.
const FILLER = /\b(full|video|videos|song|songs|lyrics?|lyrical|official|audio|mp3|hd|4k|1080p|download|ringtone|status|whatsapp|new|latest|hindi|movie|film|gaana|gana|music)\b/gi;

export function stripFiller(q) {
  const out = String(q || '')
    .replace(FILLER, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return out || String(q || '').trim(); // never empty ("new song" stays as it is)
}

// A word as it sounds: lowercase, no accents or punctuation, Hinglish spellings evened out.
export function sound(word) {
  return String(word || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ऀ-ॿ]/g, '')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/([bcdgjkpst])h/g, '$1') // jh -> j, kh -> k, bh -> b …
    .replace(/ph/g, 'f')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/q/g, 'k')
    .replace(/(.)\1+/g, '$1') // doubled letters
    .replace(/y$/, 'i')
    .replace(/a$/, ''); // "satranga"/"satrang", "kesariya"/"kesariy"
}

const words = (s) =>
  String(s || '')
    .replace(/\((?:from|feat|ft|with)[^)]*\)|\[[^\]]*\]/gi, ' ')
    .split(/[\s,&/+-]+/)
    .map(sound)
    .filter(Boolean);

function distance(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = tmp;
    }
  }
  return prev[b.length];
}

// How alike two words are, 0..1: the same sound 1; only the vowels differ 0.9
// ("yu"/"you"); one is the other plus a letter 0.8; a small typo (1 letter, 2 in
// long words) 0.75; else 0.
const skeleton = (w) => w.replace(/[aeiou]/g, '');
function sameWord(a, b) {
  if (a === b) return 1;
  const sa = skeleton(a);
  if (sa && sa === skeleton(b)) return 0.9;
  const m = Math.min(a.length, b.length);
  if (m >= 4 && Math.abs(a.length - b.length) <= 1 && (a.startsWith(b) || b.startsWith(a))) return 0.8;
  const allowed = m >= 7 ? 2 : m >= 3 ? 1 : 0;
  return allowed > 0 && distance(a, b) <= allowed ? 0.75 : 0;
}

// How well a song fits the search, 0..1: how closely each searched word is found
// in its name or artist (the name counts a little more).
export function fit(query, song) {
  const q = words(query);
  if (!q.length) return 0;
  const title = words(song.title);
  const artist = words(song.artist);
  let got = 0;
  let inTitle = 0;
  for (const w of q) {
    const t = Math.max(0, ...title.map((x) => sameWord(w, x)));
    const ar = Math.max(0, ...artist.map((x) => sameWord(w, x)));
    got += Math.max(t, ar * 0.95);
    if (t > 0) inTitle++;
  }
  return (got / q.length) * 0.85 + (inTitle > 0 ? 0.15 : 0);
}

// The search again, spelled the way the catalog is likelier to know it.
export function respell(query) {
  return String(query || '')
    .split(/\s+/)
    .map((w) => w.replace(/(.)\1+/g, '$1'))
    .join(' ');
}

// Versions people rarely mean unless they ask: covers, karaoke, instrumentals.
export const ODD_VERSION = /\b(instrumental|karaoke|originally performed|tribute|cover|backing track|8d|slowed|reverb|lo-?fi)\b/i;
