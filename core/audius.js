// Free full-length songs from Audius (audius.co), a music platform where
// artists upload their own music and choose whether apps may stream it.
// These play in Neevora's own audio player, so they keep playing in the
// background and with the screen locked (unlike YouTube songs).
// No key needed. Shared by the PC server and the Android app:
//   createAudius({ fetch })
//
// Only songs the artist allows to stream are used. Neevora also leaves out
// covers of other people's songs and re-upload-style tracks (mashups,
// "jukebox", "songs collection", slowed/reverb edits), because the uploader
// can't give permission for music that isn't theirs.
const API = 'https://api.audius.co/v1';
const APP = 'NEEVORA';
const HOUR = 60 * 60 * 1000;

// Titles that usually mean someone else's music, re-uploaded.
const NOT_THEIRS = /\b(mash ?up|jukebox|non ?stop|songs|song \d{4}|songs? collection|full song|sad song|hindi song|punjabi song|bollywood|top \d+|full album|slowed|reverb|8d audio|sped up|nightcore|bass boosted|cover|covered|karaoke|instrumental version|ringtone|lyrics?|lyrical|official (music )?(video|audio)|from the (film|movie)|ost)\b/i;

export const AUDIUS_GENRES = ['All', 'Electronic', 'Hip-Hop/Rap', 'Pop', 'R&B/Soul', 'Lo-Fi', 'Alternative', 'Rock', 'Acoustic', 'World', 'Ambient', 'Latin'];

function allowed(t) {
  if (!t || !t.id || !t.title) return false;
  if (t.is_delete || t.is_unlisted || t.is_available === false) return false;
  if (t.access && t.access.stream === false) return false; // the artist hasn't allowed streaming
  if (t.is_stream_gated) return false; // only for paying fans / followers
  if (t.is_streamable === false) return false;
  if (Array.isArray(t.allowed_api_keys) && t.allowed_api_keys.length) return false; // limited to certain apps
  if (t.cover_original_song_title || t.cover_original_artist) return false; // a cover of someone else's song
  if (NOT_THEIRS.test(t.title)) return false;
  if (!t.duration || t.duration < 60 || t.duration > 15 * 60) return false; // clips and long DJ mixes
  return true;
}

function toTrack(t) {
  const art = t.artwork || {};
  return {
    id: 'aud:' + t.id,
    title: t.title,
    artist: t.user?.name || 'Audius artist',
    artistId: null,
    album: 'Free on Audius',
    albumId: null,
    artwork: art['480x480'] || art['1000x1000'] || art['150x150'] || null,
    duration: Math.round(t.duration * 1000),
    preview: null,
    // Full song, streamed straight from Audius (it picks the nearest server).
    src: `${API}/tracks/${encodeURIComponent(t.id)}/stream?app_name=${APP}`,
    explicit: false,
    genre: t.genre || '',
    mood: t.mood || '',
    year: (t.release_date || t.created_at || '').slice(0, 4),
    audius: true,
    // The artist lets listeners download this song (Neevora Downloads).
    downloadable: Boolean(t.is_downloadable && !t.is_download_gated),
    verified: Boolean(t.user?.is_verified),
    link: t.permalink ? 'https://audius.co' + t.permalink : 'https://audius.co',
  };
}

export function createAudius({ fetch }) {
  const memo = new Map();
  function cached(key, ttl, fn) {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.t < ttl) return hit.p;
    const p = fn();
    memo.set(key, { t: Date.now(), p });
    p.catch(() => memo.delete(key));
    if (memo.size > 200) memo.delete(memo.keys().next().value);
    return p;
  }

  async function get(path, params = {}) {
    const q = new URLSearchParams({ ...params, app_name: APP });
    const res = await fetch(`${API}${path}?${q}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw Object.assign(new Error(`Free music is unavailable right now (${res.status})`), { status: 502 });
    const body = await res.json();
    return Array.isArray(body.data) ? body.data : [];
  }

  // Verified artists first, then the most played.
  const rank = (list) => list.sort((a, b) => Number(b.user?.is_verified) - Number(a.user?.is_verified) || (b.play_count || 0) - (a.play_count || 0));

  function trending(genre = 'All') {
    const g = AUDIUS_GENRES.includes(genre) ? genre : 'All';
    return cached(`trending:${g}`, HOUR, async () => {
      const rows = await get('/tracks/trending', { limit: '60', time: 'week', ...(g !== 'All' ? { genre: g } : {}) });
      return rows.filter(allowed).map(toTrack).slice(0, 40);
    });
  }

  // Search reaches every upload, including re-uploads by random accounts, so
  // only artists Audius has verified are included.
  function search(term) {
    const q = String(term || '').trim().slice(0, 80);
    if (!q) return Promise.resolve([]);
    return cached(`search:${q.toLowerCase()}`, HOUR, async () => {
      const rows = await get('/tracks/search', { query: q, limit: '50' });
      return rank(rows.filter((t) => allowed(t) && t.user?.is_verified)).map(toTrack).slice(0, 25);
    });
  }

  // Free full songs for a mood mix or Focus mode: verified artists only, as in search.
  // genre / mood: Audius's own labels ("Lo-Fi", "Ambient", "Peaceful", "Energizing" ...).
  function mood({ query, genre, mood: feel }) {
    const q = String(query || '').trim().slice(0, 60);
    if (!q) return Promise.resolve([]);
    const params = { query: q, limit: '50', ...(genre ? { genre } : {}), ...(feel ? { mood: feel } : {}) };
    return cached(`mood:${q.toLowerCase()}:${genre || ''}:${feel || ''}`, 6 * HOUR, async () => {
      const rows = await get('/tracks/search', params);
      return rank(rows.filter((t) => allowed(t) && t.user?.is_verified)).map(toTrack).slice(0, 30);
    });
  }

  // The same song, uploaded by the artist themself, for a song from Apple's
  // catalog (title, artist, duration in ms). Strict on purpose: a wrong song
  // is worse than YouTube. Returns an Audius track or null.
  function match({ title, artist, duration }) {
    const want = songKey(title);
    const artists = artistNames(artist);
    const secs = Number(duration) / 1000;
    if (!want.core || !artists.length || !(secs > 0)) return Promise.resolve(null);
    const q = `${artists[0]} ${want.core}`.slice(0, 80);
    return cached(`match:${artists.join('|')}:${want.core}:${Math.round(secs)}`, HOUR, async () => {
      const rows = await get('/tracks/search', { query: q, limit: '25' });
      const hits = rows.filter((t) => {
        if (!allowed(t) || !t.user?.is_verified) return false; // only accounts Audius has confirmed are the artist
        if (!artists.includes(norm(t.user.name)) && !artists.includes(norm(t.user.handle))) return false;
        if (Math.abs(t.duration - secs) > Math.max(3, secs * 0.02)) return false; // a different recording or edit
        const got = songKey(t.title, artists);
        return got.core === want.core && got.tags === want.tags; // same title, same version (no remix/live/acoustic…)
      });
      return hits.length ? toTrack(rank(hits)[0]) : null;
    });
  }

  return { trending, search, match, mood };
}

/* ---------- Matching helpers ---------- */

const norm = (s) =>
  String(s || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// "A, B & C feat. D" -> ["a", "b", "c", "d", "a b and c feat d"]
function artistNames(artist) {
  const full = norm(artist);
  const parts = String(artist || '')
    .split(/\s*(?:,|&|\bx\b|\band\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s*/i)
    .map(norm)
    .filter(Boolean);
  return [...new Set([...parts, full].filter(Boolean))];
}

// Words that mean a different recording of the song.
const VERSION = /\b(remix|rmx|mix|edit|live|acoustic|unplugged|instrumental|karaoke|cover|version|remaster|remastered|demo|reprise|vip|bootleg|flip|rework|sped|slowed|reverb|extended|radio|club|dub|stripped|orchestral|piano|lofi|lo fi|8d|nightcore|mashup|tribute|session|sessions|rerecorded|re recorded|mono|stereo|clean|explicit)\b/g;

// The title without featured artists or "(From the film …)", plus the set of
// version words, e.g. "Song (Live) [feat. X]" -> { core: "song", tags: "live" }.
function songKey(title, artists = []) {
  let t = String(title || '')
    .replace(/[([](?:feat|ft|featuring|with)\.?\s[^)\]]*[)\]]/gi, ' ')
    .replace(/\s(?:feat|ft|featuring)\.?\s.*$/i, ' ')
    .replace(/[([]\s*from\s[^)\]]*[)\]]/gi, ' ')
    .replace(/\s-\s*from\s.*$/i, ' ');
  let n = norm(t);
  // Audius uploads are often called "Artist - Song".
  for (const a of artists) if (a && n.startsWith(a + ' ')) n = n.slice(a.length + 1);
  const tags = [...new Set(n.match(VERSION) || [])].sort().join(' ');
  const core = norm(n.replace(VERSION, ' '));
  return { core, tags };
}
