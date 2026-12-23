// Viewer profiles and listening history.
//
// The data lives in the Neevora folder on the computer running the server:
//   data/viewers.json  - the data Neevora reads and writes
//   data/viewers.csv   - the "data sheet": one row per viewer (open in Excel / Google Sheets)
//   data/plays.csv     - one row per song played, by which viewer
// Each viewer gets a long random ID kept in their browser; the API only ever
// returns a viewer's own data, never a list of everyone.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alreadySaved, playRecord, playTime, statsFor as historyStats, tasteFor, validateProfile } from '../core/taste.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const DB = path.join(dir, 'viewers.json');
const VIEWERS_CSV = path.join(dir, 'viewers.csv');
const PLAYS_CSV = path.join(dir, 'plays.csv');
const MAX_HISTORY = 2000; // plays kept per viewer

let db = { viewers: {} };
try {
  db = JSON.parse(fs.readFileSync(DB, 'utf8'));
} catch {
  db = { viewers: {} };
}

let writeTimer;
function persist() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(writeAll, 400);
}

// A cell for the sheet: quoted, and never read as a formula by Excel.
function cell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
const row = (values) => values.map(cell).join(',');

// "2026-11-10 18:47" in this computer's time zone: easy to read and sort.
function sheetTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function writeAll() {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(DB, JSON.stringify(db));
  const viewers = Object.values(db.viewers).sort((a, b) => a.joined.localeCompare(b.joined));
  const vRows = [row(['Name', 'Age', 'Joined', 'Last seen', 'Songs played', 'Minutes listened', 'Favourite artist', 'Viewer ID'])];
  const pRows = [row(['Played at', 'Viewer', 'Age', 'Song', 'Artist', 'Album', 'Seconds', 'Viewer ID'])];
  for (const v of viewers) {
    const stats = statsFor(v);
    vRows.push(
      row([v.name, v.age, sheetTime(v.joined), sheetTime(v.lastSeen), stats.plays, stats.minutes, stats.topArtists[0]?.name || '', v.id.slice(0, 8)]),
    );
    for (const p of v.history) pRows.push(row([sheetTime(p.at), v.name, v.age, p.title, p.artist, p.album, p.seconds, v.id.slice(0, 8)]));
  }
  // BOM so Excel shows Hindi/Tamil names correctly
  fs.writeFileSync(VIEWERS_CSV, '﻿' + vRows.join('\r\n') + '\r\n');
  fs.writeFileSync(PLAYS_CSV, '﻿' + pRows.join('\r\n') + '\r\n');
}

const validate = validateProfile;

const now = () => new Date().toISOString();

const statsFor = (v) => historyStats(v.history);

function profile(v) {
  return {
    id: v.id,
    name: v.name,
    age: v.age,
    joined: v.joined,
    stats: statsFor(v),
    history: v.history.slice(-200).reverse(), // newest first
  };
}

function find(id) {
  const v = typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) ? db.viewers[id] : null;
  if (!v) throw Object.assign(new Error('Profile not found'), { status: 404 });
  v.lastSeen = now();
  return v;
}

export function createViewer(body) {
  const { name, age } = validate(body);
  // Signing in brings the account's profile ID: keep its history if it's already here.
  const given = typeof body.id === 'string' && /^[a-f0-9]{32}$/.test(body.id) ? body.id : null;
  if (given && db.viewers[given]) {
    Object.assign(db.viewers[given], { name, age, lastSeen: now() });
    persist();
    return profile(db.viewers[given]);
  }
  const id = given || crypto.randomBytes(16).toString('hex');
  const joined = given && /^\d{4}-\d{2}-\d{2}T/.test(body.joined || '') ? body.joined : now();
  db.viewers[id] = { id, name, age, joined, lastSeen: now(), history: [] };
  persist();
  return profile(db.viewers[id]);
}

export const getViewer = (id) => profile(find(id));

// Has this browser filled in its name and age? (Used to guard the YouTube features.)
export const isViewer = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) && Boolean(db.viewers[id]);

export function updateViewer(id, body) {
  const v = find(id);
  Object.assign(v, validate({ name: body.name ?? v.name, age: body.age ?? v.age }));
  persist();
  return profile(v);
}

export function deleteViewer(id) {
  find(id);
  delete db.viewers[id];
  persist();
}

// What a viewer likes, for building their mixes.
export const viewerTaste = (id) => tasteFor(find(id).history);
export const viewerHistory = (id) => find(id).history;

export function addPlay(id, t) {
  const v = find(id);
  const play = playRecord(t, playTime(t?.at));
  if (alreadySaved(v.history, play)) return { ok: true, plays: v.history.length };
  v.history.push(play);
  if (v.history.length > MAX_HISTORY) v.history.splice(0, v.history.length - MAX_HISTORY);
  persist();
  return { ok: true, plays: v.history.length };
}

// Save before the server stops.
process.on('exit', () => {
  clearTimeout(writeTimer);
  try {
    writeAll();
  } catch {
    /* nothing to save */
  }
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
