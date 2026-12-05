// Artist photos and "fans also like" (Deezer + Wikipedia), cached in .cache/artists.json.
// The logic lives in core/artists.js (shared with the Android app).
import { createArtists, norm } from '../core/artists.js';
import { diskCache } from './disk-cache.js';

export { norm };
export const { artistInfo } = createArtists({ fetch, cache: diskCache('artists.json', 1500) });
