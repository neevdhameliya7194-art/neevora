// Viewer feedback, saved as a sheet you can open in Excel / Google Sheets:
//   data/feedback.csv  (and data/feedback.json, which Neevora reads)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const JSON_FILE = path.join(dir, 'feedback.json');
const CSV_FILE = path.join(dir, 'feedback.csv');
export const KINDS = { idea: 'Idea', bug: 'Problem', love: 'Love it', other: 'Other' };

let items = [];
try {
  items = JSON.parse(fs.readFileSync(JSON_FILE, 'utf8'));
} catch {
  items = [];
}

const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // never run as an Excel formula
  return '"' + s.replace(/"/g, '""') + '"';
};
const stamp = (iso) => {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function write() {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(JSON_FILE, JSON.stringify(items, null, 1));
  const rows = [['Sent', 'Rating', 'Type', 'Message', 'Viewer', 'Age', 'Viewer ID', 'Screen'].map(cell).join(',')];
  for (const f of items) rows.push([stamp(f.at), f.rating ?? '', KINDS[f.kind] || f.kind, f.message, f.name, f.age ?? '', f.viewer, f.screen].map(cell).join(','));
  fs.writeFileSync(CSV_FILE, '﻿' + rows.join('\r\n') + '\r\n');
}

// At most 5 messages per 10 minutes from one device, to keep the sheet clean.
const recent = new Map();
function allowed(ip) {
  const now = Date.now();
  const times = (recent.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (times.length >= 5) return false;
  times.push(now);
  recent.set(ip, times);
  return true;
}

const clean = (s, max) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);

export function saveFeedback(body, ip) {
  const message = clean(body.message, 2000);
  if (message.length < 3) throw Object.assign(new Error('Please write a few words'), { status: 400 });
  const rating = Number(body.rating);
  if (!allowed(ip)) throw Object.assign(new Error('Thanks! You have sent a lot of feedback just now. Please try again in a few minutes.'), { status: 429 });
  items.push({
    at: new Date().toISOString(),
    rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null,
    kind: KINDS[body.kind] ? body.kind : 'other',
    message,
    name: clean(body.name, 40),
    age: Number.isInteger(Number(body.age)) ? Number(body.age) : null,
    viewer: /^[a-f0-9]{32}$/.test(body.viewerId || '') ? body.viewerId.slice(0, 8) : '',
    screen: clean(body.screen, 40),
  });
  write();
  return { ok: true };
}
