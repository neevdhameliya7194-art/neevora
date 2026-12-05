// Neevora Originals (media/originals/catalog.json): listing, search, the
// artist and album pages, and lyrics. Shared by the PC server and the
// Android app (which carries the songs inside it).
export const ALBUM_ID = 'neevora-originals';

const slug = (s) =>
  String(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const toTrack = (s) => ({
  id: s.id,
  title: s.title,
  artist: s.artist,
  artistId: 'own-' + slug(s.artist),
  album: 'Neevora Originals',
  albumId: ALBUM_ID,
  artwork: s.artwork || '/logo.png',
  duration: s.duration,
  preview: null,
  src: s.file, // full song, played by Neevora itself
  explicit: false,
  genre: s.genre || '',
  year: s.year || '',
  original: true,
});

const words = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ');

// songs: () => the catalog's "songs" list
export function createOriginals(songs) {
  const tracks = () => songs().map(toTrack);

  function search(q) {
    const term = words(q).trim();
    if (!term) return [];
    return tracks().filter((t) => {
      const hay = words(`${t.title} ${t.artist} neevora originals`);
      return term.split(/\s+/).every((w) => hay.includes(w));
    });
  }

  function albumInfo(list = tracks()) {
    return {
      id: ALBUM_ID,
      title: 'Neevora Originals',
      artist: [...new Set(list.map((t) => t.artist))].join(', '),
      artistId: list[0]?.artistId || null,
      artwork: list[0]?.artwork || '/logo.png',
      year: list.map((t) => t.year).sort().at(-1) || '',
      trackCount: list.length,
      genre: list[0]?.genre || '',
      copyright: `℗ ${new Date().getFullYear()} ${list[0]?.artist || 'Neevora'}`,
    };
  }

  function artist(id) {
    const list = tracks().filter((t) => t.artistId === id);
    if (!list.length) return null;
    return {
      artist: { id, name: list[0].artist, genre: list[0].genre || 'Neevora Original', photo: list[0].artwork, original: true },
      related: [],
      songs: list,
      albums: [albumInfo(list)],
    };
  }

  function album() {
    const list = tracks();
    return list.length ? { album: albumInfo(list), tracks: list } : null;
  }

  function lyrics(id) {
    const s = songs().find((x) => x.id === id);
    if (!s?.lyrics) return { versions: [], instrumental: false };
    // lrc: the words timed to the song (each line's start), so they follow along as it plays.
    return { versions: [{ id: s.id, script: 'latin', synced: s.lrc || null, plain: s.lyrics, duration: Math.round(s.duration / 1000) }], instrumental: false };
  }

  // Search results with matching Originals first (as the search page expects).
  function mergeSearch(term, found) {
    const mine = search(term);
    if (!mine.length) return found;
    const ownArtists = [...new Map(mine.map((t) => [t.artistId, { id: t.artistId, name: t.artist, genre: 'Neevora Original', photo: t.artwork }])).values()];
    return {
      songs: [...mine, ...found.songs],
      artists: [...ownArtists, ...found.artists],
      albums: [{ id: ALBUM_ID, title: 'Neevora Originals', artist: mine[0].artist, artistId: mine[0].artistId, artwork: mine[0].artwork, year: mine[0].year }, ...found.albums],
    };
  }

  return { tracks, search, artist, album, lyrics, mergeSearch };
}
