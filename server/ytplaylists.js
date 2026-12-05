// Ready-made YouTube playlists, cached in .cache/ytplaylists.json.
// The logic lives in core/ytplaylists.js (shared with the cloud worker).
import { createPlaylists, PLAYLIST_CATEGORIES } from '../core/ytplaylists.js';
import { diskCache } from './disk-cache.js';

export { PLAYLIST_CATEGORIES };
export const { featuredPlaylists, searchPlaylists, playlistTracks, videoTracks, replacementVideos } = createPlaylists({
  fetch,
  cache: diskCache('ytplaylists.json'),
  key: () => process.env.YOUTUBE_API_KEY,
});
