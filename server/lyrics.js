// Time-synced lyrics from LRCLIB, cached in .cache/lyrics.json.
// The logic lives in core/lyrics.js (shared with the Android app).
import { createLyrics } from '../core/lyrics.js';
import { diskCache } from './disk-cache.js';

export const { findLyrics } = createLyrics({ fetch, cache: diskCache('lyrics.json') });
