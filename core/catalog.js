// Songs, albums, artists, charts, radios and mixes from Apple's public
// iTunes Search API and charts feed (no key needed).
// Shared by the PC server and the Android app:
//   createCatalog({ fetch, artistInfo })
import { norm } from './artists.js';

import { fit, ODD_VERSION, respell, stripFiller } from './fuzzy.js';

const ITUNES = 'https://itunes.apple.com';
const CHARTS = 'https://rss.marketingtools.apple.com/api/v2';
const HOUR = 60 * 60 * 1000;

const big = (url, size = 600) => (url ? url.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/, `/${size}x${size}bb.$2`) : null);
const year = (d) => (d ? String(d).slice(0, 4) : '');

function normTrack(r) {
  return {
    id: String(r.trackId),
    title: r.trackName,
    artist: r.artistName,
    artistId: r.artistId ? String(r.artistId) : null,
    album: r.collectionName || '',
    albumId: r.collectionId ? String(r.collectionId) : null,
    artwork: big(r.artworkUrl100),
    duration: r.trackTimeMillis || 0,
    preview: r.previewUrl || null,
    explicit: r.trackExplicitness === 'explicit',
    genre: r.primaryGenreName || '',
    year: year(r.releaseDate),
    disc: r.discNumber || 1,
    number: r.trackNumber || 0,
  };
}

function normAlbum(r) {
  return {
    id: String(r.collectionId),
    title: r.collectionName,
    artist: r.artistName,
    artistId: r.artistId ? String(r.artistId) : null,
    artwork: big(r.artworkUrl100),
    year: year(r.releaseDate),
    trackCount: r.trackCount || 0,
    genre: r.primaryGenreName || '',
    explicit: r.collectionExplicitness === 'explicit',
    copyright: r.copyright || '',
  };
}

const normArtist = (r) => ({ id: String(r.artistId), name: r.artistName, genre: r.primaryGenreName || '' });
const isSong = (r) => r.wrapperType === 'track' && r.kind === 'song';

const shuffle = (list) => {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const mainArtist = (s) => String(s || '').split(/,|&| x | feat\.?/i)[0].trim();

// Take turns from each list so the radio keeps moving between artists.
function interleave(lists) {
  const out = [];
  const seen = new Set();
  for (let i = 0; lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const t = l[i];
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
  }
  return out;
}

export function createCatalog({ fetch, artistInfo }) {
  // Small in-memory cache so repeated requests don't hit Apple's rate limit.
  const memo = new Map();
  function cached(key, ttl, fn) {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.t < ttl) return hit.p;
    const p = fn();
    memo.set(key, { t: Date.now(), p });
    p.catch(() => memo.delete(key));
    if (memo.size > 800) memo.delete(memo.keys().next().value);
    return p;
  }
  const forget = (key) => memo.delete(key);

  async function fetchJSON(url, attempt = 1) {
    const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Neevora/1.0' } });
    // Apple's servers sometimes time out on a first request (502/503/504): try again.
    if (res.status >= 502 && res.status <= 504 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
      return fetchJSON(url, attempt + 1);
    }
    if (!res.ok) {
      const err = new Error(
        res.status === 403 || res.status === 429 ? 'The music catalog is busy. Wait a minute and try again.' : `Music catalog error (${res.status})`,
      );
      err.status = res.status;
      throw err;
    }
    return JSON.parse(await res.text());
  }

  function charts(country) {
    return cached(`charts:${country}`, HOUR, async () => {
      const [songFeed, albumFeed] = await Promise.all([
        fetchJSON(`${CHARTS}/${country}/music/most-played/50/songs.json`),
        fetchJSON(`${CHARTS}/${country}/music/most-played/25/albums.json`).catch(() => null),
      ]);
      const ids = songFeed.feed.results.map((r) => r.id);
      const lookup = ids.length ? await fetchJSON(`${ITUNES}/lookup?id=${ids.join(',')}&country=${country}`) : { results: [] };
      const byId = new Map(lookup.results.filter(isSong).map((r) => [String(r.trackId), normTrack(r)]));
      const songs = ids.map((id) => byId.get(id)).filter(Boolean);
      const albums = (albumFeed?.feed.results || []).map((r) => ({
        id: r.id,
        title: r.name,
        artist: r.artistName,
        artistId: r.artistId || null,
        artwork: big(r.artworkUrl100),
        year: year(r.releaseDate),
      }));
      return { songs, albums, updated: songFeed.feed.updated };
    });
  }

  // One quick lookup for a song by its name (and artist): the songs that match,
  // best first. Used to bring a pasted song list (from Spotify, Apple Music…)
  // into Neevora's catalog, one song at a time (Apple allows ~20 lookups a minute).
  function findSong(q, country) {
    const term = encodeURIComponent(q);
    return cached(`find:${country}:${q.toLowerCase()}`, 24 * HOUR, async () => {
      const r = await fetchJSON(`${ITUNES}/search?term=${term}&country=${country}&media=music&entity=song&limit=8`);
      return { songs: r.results.filter(isSong).map(normTrack) };
    });
  }

  // Search, forgiving spelling mistakes: words like "song" or "full video" are
  // left out; if nothing fits well, the search is tried again spelled another
  // way (doubled letters evened out), then without its last word (often a
  // misspelled artist); the songs are then put in order of how well they fit
  // (core/fuzzy.js), with covers, karaoke and instrumentals after the real song.
  function search(raw, country) {
    const q = stripFiller(raw);
    const term = encodeURIComponent(q);
    return cached(`search:${country}:${q.toLowerCase()}`, HOUR, async () => {
      const [songs, artists] = await Promise.all([
        fetchJSON(`${ITUNES}/search?term=${term}&country=${country}&media=music&entity=song&limit=50`),
        fetchJSON(`${ITUNES}/search?term=${term}&country=${country}&media=music&entity=musicArtist&limit=10`).catch(() => ({ results: [] })),
      ]);
      const results = songs.results.filter(isSong);
      const good = (list) => list.some((r) => fit(q, { title: r.trackName, artist: r.artistName }) >= 0.8 && !ODD_VERSION.test(r.trackName));
      if (!good(results)) {
        const words = q.split(/\s+/);
        const tries = [respell(q), words.length > 1 ? words.slice(0, -1).join(' ') : null].filter((v) => v && v.toLowerCase() !== q.toLowerCase());
        for (const v of [...new Set(tries)].slice(0, 2)) {
          const more = await fetchJSON(`${ITUNES}/search?term=${encodeURIComponent(v)}&country=${country}&media=music&entity=song&limit=25`).catch(() => ({ results: [] }));
          const seen = new Set(results.map((r) => r.trackId));
          results.push(...more.results.filter((r) => isSong(r) && !seen.has(r.trackId)));
          if (good(results)) break;
        }
      }
      const odd = ODD_VERSION.test(q);
      const rank = (r) => fit(q, { title: r.trackName, artist: r.artistName }) - (!odd && ODD_VERSION.test(r.trackName) ? 0.6 : 0);
      // Best fit first; songs that fit equally keep Apple's order (popularity).
      const ordered = results.map((r, i) => ({ r, i, s: Math.round(rank(r) * 10) / 10 })).sort((a, b) => b.s - a.s || a.i - b.i);
      songs.results = ordered.map((x) => x.r);
      const tracks = songs.results.filter(isSong).map(normTrack);
      // Albums are derived from the matching songs to stay within Apple's rate limit.
      const albums = [];
      const seen = new Set();
      for (const r of songs.results.filter(isSong)) {
        if (!r.collectionId || seen.has(r.collectionId)) continue;
        seen.add(r.collectionId);
        albums.push({
          id: String(r.collectionId),
          title: r.collectionName,
          artist: r.collectionArtistName || r.artistName,
          artistId: r.artistId ? String(r.artistId) : null,
          artwork: big(r.artworkUrl100),
          year: year(r.releaseDate),
        });
      }
      return {
        songs: tracks,
        artists: artists.results.filter((r) => r.wrapperType === 'artist').map(normArtist),
        albums: albums.slice(0, 16),
      };
    });
  }

  function album(id, country) {
    return cached(`album:${country}:${id}`, 6 * HOUR, async () => {
      const data = await fetchJSON(`${ITUNES}/lookup?id=${id}&entity=song&country=${country}&limit=200`);
      const col = data.results.find((r) => r.wrapperType === 'collection');
      if (!col) throw Object.assign(new Error('Album not found'), { status: 404 });
      const tracks = data.results
        .filter(isSong)
        .map(normTrack)
        .sort((a, b) => a.disc - b.disc || a.number - b.number);
      return { album: normAlbum(col), tracks };
    });
  }

  function artist(id, country) {
    return cached(`artist:${country}:${id}`, 6 * HOUR, async () => {
      const [songs, albums] = await Promise.all([
        fetchJSON(`${ITUNES}/lookup?id=${id}&entity=song&country=${country}&limit=50`),
        fetchJSON(`${ITUNES}/lookup?id=${id}&entity=album&country=${country}&limit=60`),
      ]);
      const info = songs.results.find((r) => r.wrapperType === 'artist') || albums.results.find((r) => r.wrapperType === 'artist');
      if (!info) throw Object.assign(new Error('Artist not found'), { status: 404 });
      const albumList = albums.results
        .filter((r) => r.wrapperType === 'collection')
        .map(normAlbum)
        .sort((a, b) => (b.year || '').localeCompare(a.year || ''));
      const base = normArtist(info);
      // Photo and "fans also like" (optional: the page works without them).
      const extra = await artistInfo(base.name).catch(() => null);
      return {
        artist: { ...base, photo: extra?.photo || null },
        related: extra?.related || [],
        songs: songs.results.filter(isSong).map(normTrack),
        albums: albumList,
      };
    });
  }

  /* ---------------- Artist radio ---------------- */

  // Songs by an artist found by name (search, then keep only their songs).
  function songsByName(name, country, limit = 8) {
    return cached(`songsby:${country}:${norm(name)}`, 12 * HOUR, async () => {
      const r = await fetchJSON(`${ITUNES}/search?term=${encodeURIComponent(name)}&country=${country}&media=music&entity=song&limit=30`);
      const key = norm(name);
      const seen = new Set();
      return r.results
        .filter(isSong)
        .map(normTrack)
        .filter((t) => norm(t.artist).includes(key))
        .filter((t) => (seen.has(norm(t.title)) ? false : seen.add(norm(t.title))))
        .slice(0, limit);
    });
  }

  function radio(name, country, itunesId = null) {
    return cached(`radio:${country}:${norm(name)}`, 6 * HOUR, async () => {
      const [info, own] = await Promise.all([
        artistInfo(name).catch(() => null),
        itunesId ? artist(itunesId, country).then((a) => a.songs, () => songsByName(name, country, 15)) : songsByName(name, country, 15),
      ]);
      const related = (info?.related || []).slice(0, 5);
      const theirs = await Promise.all(related.map((r) => songsByName(r.name, country, 6).catch(() => [])));
      // Pattern: 2 of the artist's songs, then 1 from a similar artist, and so on.
      const mine = shuffle(own).slice(0, 15);
      const others = interleave(theirs.map(shuffle));
      const tracks = [];
      while (mine.length || others.length) {
        tracks.push(...mine.splice(0, 2), ...others.splice(0, 1));
      }
      if (!tracks.length) throw Object.assign(new Error(`No songs found for ${name}`), { status: 404 });
      return {
        name: info?.name || name,
        photo: info?.photo || null,
        related: info?.related || [],
        tracks: tracks.slice(0, 50),
      };
    });
  }

  // Radios for the artists in the charts right now.
  function popularRadios(country) {
    return cached(`radios:${country}`, 6 * HOUR, async () => {
      const { songs } = await charts(country);
      const names = [];
      for (const t of songs) {
        const n = mainArtist(t.artist);
        if (n && !names.some((x) => norm(x) === norm(n))) names.push(n);
        if (names.length >= 18) break;
      }
      let failed = false;
      const infos = await Promise.all(names.map((n) => artistInfo(n).catch(() => ((failed = true), null))));
      // Some lookups failed: build this list again in a minute instead of keeping it for hours.
      if (failed) setTimeout(() => forget(`radios:${country}`), 60_000);
      return infos.filter((i) => i?.photo).map((i) => ({ name: i.name, photo: i.photo }));
    });
  }

  /* ---------------- Made for you ---------------- */

  // taste: { plays, topArtists, playedArtists, repeats } (see taste.js)
  function mixesFor(who, taste, country, likedArtists) {
    // Artists the viewer plays most, topped up with artists from their liked songs.
    const seeds = [...taste.topArtists];
    for (const n of likedArtists) if (!seeds.some((s) => norm(s) === norm(n))) seeds.push(n);
    const key = `mixes:${who}:${country}:${taste.plays >> 3}:${seeds.slice(0, 4).map(norm).join('|')}`;
    return cached(key, 3 * HOUR, async () => {
      if (!seeds.length) return { mixes: [], ready: false };
      const radios = (await Promise.all(seeds.slice(0, 4).map((n) => radio(n, country).catch(() => null)))).filter(Boolean);
      const mixes = radios.slice(0, 3).map((r, i) => ({
        key: `daily-${i + 1}`,
        title: `Daily Mix ${i + 1}`,
        description: [r.name, ...r.related.slice(0, 2).map((x) => x.name)].join(', ') + ' and more',
        photo: r.photo,
        tracks: r.tracks,
      }));

      // Discover: similar artists the viewer hasn't played yet.
      const played = new Set(taste.playedArtists.map(norm));
      const fresh = [];
      for (const r of radios) for (const rel of r.related) if (!played.has(norm(rel.name)) && !fresh.some((f) => norm(f.name) === norm(rel.name))) fresh.push(rel);
      if (fresh.length) {
        const picks = fresh.slice(0, 8);
        const lists = await Promise.all(picks.map((a) => songsByName(a.name, country, 4).catch(() => [])));
        const tracks = interleave(lists.map(shuffle)).slice(0, 30);
        if (tracks.length >= 5) {
          mixes.push({
            key: 'discover',
            title: 'Discover for you',
            description: `New to you: ${picks.slice(0, 3).map((a) => a.name).join(', ')} and more`,
            photo: picks[0].photo,
            tracks,
          });
        }
      }

      // On Repeat: the songs they keep coming back to.
      if (taste.repeats.length >= 3) {
        mixes.push({
          key: 'on-repeat',
          title: 'On Repeat',
          description: 'The songs you play the most',
          photo: taste.repeats[0].artwork,
          tracks: taste.repeats,
        });
      }
      return { mixes, ready: mixes.length > 0 };
    });
  }

  /* ---------------- New releases ---------------- */

  // The newest albums and singles of up to 10 artists, in one lookup (Apple
  // answers each artist's newest first). For "New releases for you".
  function latest(ids, country) {
    const list = [...new Set(ids.filter((x) => /^\d+$/.test(x)))].slice(0, 10).sort();
    if (!list.length) return Promise.resolve({ albums: [] });
    return cached(`latest:${country}:${list.join(',')}`, 3 * HOUR, async () => {
      const data = await fetchJSON(`${ITUNES}/lookup?id=${list.join(',')}&entity=album&limit=4&sort=recent&country=${country}`);
      const albums = [];
      let watched = null; // the artist whose albums follow
      for (const r of data.results) {
        if (r.wrapperType === 'artist') watched = String(r.artistId);
        else if (r.wrapperType === 'collection' && watched) albums.push({ ...normAlbum(r), watched, released: r.releaseDate || '' });
      }
      return { albums };
    });
  }

  return { charts, search, findSong, album, artist, radio, popularRadios, mixesFor, latest };
}
