// Familiar or new? Shared by every recommendation (Flow, Journeys, mood mixes)
// and by the Discovery Dial, which sets the share of new music.
//   familiar song:  in Liked Songs or listened to before (history / signals)
//   known artist:   an artist the listener plays or likes
import { library } from './library.js';
import { history } from './history.js';
import { mainArtist, signals, tasteWeights } from './signals.js';
import { settings } from './settings.js';

// The Discovery Dial (0–100) and its five settings.
export const DIAL_LEVELS = [
  { max: 20, name: 'Familiar Favorites', text: 'Mostly songs you already love, with a rare new one.' },
  { max: 40, name: 'Mostly Familiar', text: 'Your favourites first, plus a few new songs from artists you know.' },
  { max: 60, name: 'Balanced Discovery', text: 'About half familiar, half new.' },
  { max: 80, name: 'Explore New Music', text: 'Mostly new songs, still close to your taste.' },
  { max: 100, name: 'Adventure Mode', text: 'New artists and sounds you have not heard, with a few favourites to keep you anchored.' },
];
export const dialValue = () => {
  const v = Number(settings.get().discovery);
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 40;
};
export const dialLevel = (v = dialValue()) => DIAL_LEVELS.find((l) => v <= l.max) || DIAL_LEVELS[DIAL_LEVELS.length - 1];
// Share of new songs a queue should have at this setting: 5% … 90%.
export const newShare = (v = dialValue()) => 0.05 + (v / 100) * 0.85;

// One snapshot per ranking pass (cheap to build, avoids re-reading stores per song).
export function familiarity() {
  const liked = library.get().liked;
  const likedIds = new Set(liked.map((t) => t.id));
  const heardIds = new Set([...Object.keys(signals.get().heard), ...Object.keys(history.get().songs)]);
  const taste = tasteWeights(liked);
  const artistKnown = (artist) => (taste.artists.get(mainArtist(artist).toLowerCase()) || 0) > 0.08;
  return {
    taste,
    likedIds,
    isFamiliar: (t) => likedIds.has(t.id) || heardIds.has(t.id),
    artistKnown,
  };
}
