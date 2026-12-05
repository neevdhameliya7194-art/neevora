// Full-length YouTube matches for songs (YouTube Data API, key from .env),
// cached in .cache/youtube.json. The logic lives in core/youtube.js
// (shared with the cloud worker; the key never goes into the app).
import { createYouTube } from '../core/youtube.js';
import { diskCache } from './disk-cache.js';

const yt = createYouTube({ fetch, cache: diskCache('youtube.json'), key: () => process.env.YOUTUBE_API_KEY });
export const youtubeEnabled = yt.enabled;
export const findVideos = yt.findVideos;
