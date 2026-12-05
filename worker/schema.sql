-- Neevora cloud helper database (Cloudflare D1, free plan).
CREATE TABLE IF NOT EXISTS viewers (
  id TEXT PRIMARY KEY,          -- the app's private 32-character ID
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  joined TEXT NOT NULL,
  last_seen TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  viewer TEXT NOT NULL,
  at TEXT NOT NULL,
  track_id TEXT NOT NULL,
  title TEXT, artist TEXT, album TEXT,
  seconds INTEGER
);
CREATE INDEX IF NOT EXISTS plays_viewer ON plays (viewer);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  rating INTEGER, kind TEXT, message TEXT NOT NULL,
  name TEXT, age INTEGER, viewer TEXT, screen TEXT
);
-- YouTube answers, so each song is only looked up once (saves the free quota).
CREATE TABLE IF NOT EXISTS cache (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  t INTEGER NOT NULL
);
-- Request counts per device (hashed address), to stop abuse of the free quota.
CREATE TABLE IF NOT EXISTS hits (
  who TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS hits_who ON hits (who, kind, at);
-- Community libraries: songs listeners publish for everyone (files are in KV "MEDIA").
CREATE TABLE IF NOT EXISTS clibs (
  id TEXT PRIMARY KEY,          -- 12 hex characters
  owner TEXT NOT NULL,          -- a one-way fingerprint of the publisher's private ID
  name TEXT NOT NULL,
  artist TEXT NOT NULL,         -- the name the publisher shows
  about TEXT, genre TEXT,
  cover_v INTEGER NOT NULL DEFAULT 0,   -- 0 = no cover; goes up with each new cover
  published INTEGER NOT NULL DEFAULT 0,
  rights_at TEXT,               -- when they confirmed the songs are their own
  created TEXT NOT NULL,
  updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS clibs_owner ON clibs (owner);
CREATE TABLE IF NOT EXISTS csongs (
  id TEXT PRIMARY KEY,
  lib TEXT NOT NULL,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  duration INTEGER NOT NULL DEFAULT 0,  -- milliseconds
  size INTEGER NOT NULL,
  type TEXT NOT NULL,
  pos INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS csongs_lib ON csongs (lib, pos);
CREATE INDEX IF NOT EXISTS csongs_owner ON csongs (owner);
CREATE TABLE IF NOT EXISTS creports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  lib TEXT NOT NULL, song TEXT,
  reason TEXT, message TEXT
);
-- Shared (collaborative) playlists: song details only, no audio (see shared.js).
CREATE TABLE IF NOT EXISTS splaylists (
  id TEXT PRIMARY KEY,          -- 10 hex characters
  name TEXT NOT NULL,
  owner TEXT NOT NULL,          -- hash of the sharer's key (rename / delete)
  edit TEXT NOT NULL,           -- hash of the "add songs" key in the link
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS ssongs (
  pl TEXT NOT NULL,
  sid TEXT NOT NULL,            -- the song's id
  pos REAL NOT NULL,
  track TEXT NOT NULL,          -- song details (JSON)
  by TEXT,                      -- who added it (their first name)
  added TEXT NOT NULL,
  PRIMARY KEY (pl, sid)
);
CREATE INDEX IF NOT EXISTS ssongs_pl ON ssongs (pl, pos);
-- YouTube quota used per day (Pacific time, when Google resets it).
CREATE TABLE IF NOT EXISTS quota (
  day TEXT PRIMARY KEY,
  units INTEGER NOT NULL DEFAULT 0,
  exhausted INTEGER NOT NULL DEFAULT 0
);
-- Sign-in accounts (Google or email via Firebase), each tied to one profile.
CREATE TABLE IF NOT EXISTS accounts (
  uid TEXT PRIMARY KEY,         -- Firebase account ID
  viewer TEXT NOT NULL,         -- viewers.id
  email TEXT,
  provider TEXT,                -- google.com or password
  created TEXT NOT NULL,
  last_seen TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS accounts_viewer ON accounts (viewer);
-- One account per profile, even when two sign-ins arrive at the same moment.
CREATE UNIQUE INDEX IF NOT EXISTS accounts_viewer_one ON accounts (viewer);
-- YouTube channels shown as Community libraries (owner only, see channels.js).
CREATE TABLE IF NOT EXISTS cchannels (
  lib TEXT PRIMARY KEY,         -- clibs.id
  channel TEXT NOT NULL,        -- YouTube channel ID (UC...)
  uploads TEXT NOT NULL,        -- its uploads playlist (UU...)
  title TEXT,
  synced INTEGER NOT NULL DEFAULT 0,   -- last check (ms)
  latest TEXT,                  -- newest upload seen
  total INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cvideos (
  id TEXT PRIMARY KEY,          -- lib + ':' + video
  lib TEXT NOT NULL,
  video TEXT NOT NULL,
  title TEXT NOT NULL,
  duration INTEGER NOT NULL DEFAULT 0,
  artwork TEXT,
  pos INTEGER NOT NULL DEFAULT 0,
  published TEXT
);
CREATE INDEX IF NOT EXISTS cvideos_lib ON cvideos (lib, pos);
-- Neevora Anywhere: each signed-in listener's playlists, likes, settings,
-- capsules … one row per kind of data, with a version for safe merging (sync.js).
CREATE TABLE IF NOT EXISTS sync (
  uid TEXT NOT NULL,            -- Firebase account ID
  kind TEXT NOT NULL,           -- library | prefs | hidden | journeys | capsules | passport | position
  data TEXT NOT NULL,           -- JSON
  version INTEGER NOT NULL,
  updated INTEGER NOT NULL,     -- ms
  PRIMARY KEY (uid, kind)
);
-- The leaderboard: whether a listener chose to be on it (no row: 13+ shown, under-13 hidden).
CREATE TABLE IF NOT EXISTS board (
  viewer TEXT PRIMARY KEY,      -- viewers.id
  show INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS plays_at ON plays (at);
