// Parses LRC lyrics into lines and words with start/end times (seconds).
//
//   [00:19.02] Kaise tujhse dil na lagaaye koi
//   [00:23.40] <00:23.40>Word <00:23.71>by <00:24.02>word   (enhanced LRC)
//
// Most lyrics only time each line. Then each word's moment is estimated by
// sharing the line's time between its words by length (longer words take
// longer to sing). If a line carries real word times, those are used as-is.

const TIME = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
const WORD_TIME = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g;
const HAS_WORD_TIMES = /<\d{1,3}:\d{1,2}/;

const toSec = (m, s) => Number(m) * 60 + Number(String(s).replace(':', '.'));

export function parseLrc(text, songLength = 0) {
  const raw = [];
  for (const line of text.split(/\r?\n/)) {
    const stamps = [...line.matchAll(TIME)];
    if (!stamps.length) continue; // [ar:], [ti:] and other tags
    const body = line.replace(TIME, '').trim();
    for (const st of stamps) raw.push({ t: toSec(st[1], st[2]), body });
  }
  raw.sort((a, b) => a.t - b.t);

  const lines = [];
  raw.forEach((l, i) => {
    const next = raw[i + 1]?.t ?? (songLength || l.t + 6);
    const text = l.body.replace(WORD_TIME, '').replace(/\s+/g, ' ').trim();
    if (!text) {
      // An empty line marks a break (instrumental part).
      lines.push({ t: l.t, end: next, text: '', words: [], gap: true });
      return;
    }
    const words = HAS_WORD_TIMES.test(l.body) ? exactWords(l.body, l.t, next) : estimateWords(text, l.t, next);
    lines.push({ t: l.t, end: words.at(-1)?.end ?? next, next, text, words });
  });
  return lines;
}

function exactWords(body, start, next) {
  const parts = body.split(WORD_TIME);
  // split() with 2 groups gives: [lead, m, s, word, m, s, word, ...]
  const words = [];
  let t = start;
  if (parts[0].trim()) for (const w of parts[0].trim().split(/\s+/)) words.push({ text: w, t, end: t });
  for (let i = 1; i < parts.length; i += 3) {
    t = toSec(parts[i], parts[i + 1]);
    for (const w of parts[i + 2].trim().split(/\s+/).filter(Boolean)) words.push({ text: w, t, end: t });
  }
  words.forEach((w, i) => (w.end = words[i + 1]?.t ?? Math.min(next, w.t + 1.2)));
  return words;
}

function estimateWords(text, start, next) {
  const parts = text.split(' ');
  const chars = text.replace(/\s/g, '').length;
  // How long the line is actually sung: until the next line, unless there's
  // a long instrumental gap, in which case assume a natural singing pace.
  const gap = Math.max(0.3, next - start - 0.15);
  const sung = gap > 9 ? Math.min(gap, Math.max(1.5, chars * 0.14)) : gap;
  // Weight = letters + a little for the gap between words.
  const weights = parts.map((w) => [...w].length + 1.2);
  const total = weights.reduce((a, b) => a + b, 0);
  let t = start;
  return parts.map((w, i) => {
    const d = (weights[i] / total) * sung;
    const word = { text: w, t, end: t + d };
    t += d;
    return word;
  });
}

// Index of the line being sung at time `t` (-1 before the first line).
export function lineAt(lines, t) {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
