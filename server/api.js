// /api routes. Apple's iTunes Search API and charts feed need no key.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findVideos, youtubeEnabled } from './youtube.js';
import { findLyrics } from './lyrics.js';
import { addPlay, createViewer, deleteViewer, getViewer, isViewer, updateViewer, viewerHistory, viewerTaste } from './viewers.js';
import { insightsFor } from '../core/insights.js';
import { artistInfo } from './artists.js';
import { featuredPlaylists, playlistTracks, replacementVideos, searchPlaylists, videoTracks, PLAYLIST_CATEGORIES } from './ytplaylists.js';
import { saveFeedback } from './feedback.js';
import { clientIp, limiter } from './client-ip.js';
import { directory, podcastFeed, talks, TALK_CATEGORIES } from './podcasts.js';
import { ALBUM_ID, originalAlbum, originalArtist, originalLyrics, originalTracks, searchOriginals } from './originals.js';

import { createCatalog } from '../core/catalog.js';
import { createAudius, AUDIUS_GENRES } from '../core/audius.js';

// Charts, search, albums, artists, radios and mixes (shared with the Android app).
const catalog = createCatalog({ fetch, artistInfo });
const { charts, search, album, artist, popularRadios, latest } = catalog;
export const radio = catalog.radio;
// Free full songs from Audius (artists allow streaming; they play in the background).
const audius = createAudius({ fetch });
const mixesFor = (viewerId, country, likedArtists) => catalog.mixesFor(viewerId, viewerTaste(viewerId), country, likedArtists);

function send(res, status, body, maxAge = 0) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 16_000) {
        reject(Object.assign(new Error('Request too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(Object.assign(new Error('Bad request'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// Which build of the app is being served (changes after every `npm run build`),
// so open tabs can tell they're out of date and offer a refresh.
const distIndex = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'index.html');
function buildVersion() {
  if (!process.argv.includes('--prod')) return 'dev';
  try {
    return /assets\/index-([\w-]+)\.js/.exec(fs.readFileSync(distIndex, 'utf8'))?.[1] || 'unknown';
  } catch {
    return 'unknown';
  }
}

// At most 5 new profiles per device per hour.
const newProfileAllowed = limiter(5, 60 * 60 * 1000);

// /api/viewers...: profiles (see viewers.js)
async function handleViewers(req, res, parts, q, country) {
  const [, id, sub] = parts;
  const m = req.method;
  if (id && sub === 'mixes' && m === 'GET') {
    const liked = (q.get('liked') || '')
      .split('|')
      .map((s) => s.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 5);
    return send(res, 200, await mixesFor(id, country, liked));
  }
  if (!id && m === 'POST') {
    // Stops someone filling the viewers sheet with fake profiles.
    if (!newProfileAllowed(clientIp(req))) return send(res, 429, { error: 'Too many new profiles from this device. Please try again later.' });
    return send(res, 201, createViewer(await readBody(req)));
  }
  if (id && !sub && m === 'GET') return send(res, 200, getViewer(id));
  if (id && !sub && m === 'PATCH') return send(res, 200, updateViewer(id, await readBody(req)));
  if (id && !sub && m === 'DELETE') return (deleteViewer(id), send(res, 200, { ok: true }));
  if (id && sub === 'plays' && m === 'POST') return send(res, 200, addPlay(id, await readBody(req)));
  if (id && sub === 'insights' && m === 'POST') {
    const b = await readBody(req);
    return send(res, 200, insightsFor(viewerHistory(id), { offset: Number(b.offset) || 0, liked: Array.isArray(b.liked) ? b.liked.slice(0, 200) : [] }));
  }
  return send(res, 405, { error: 'Not allowed' });
}

export async function handleApi(req, res) {
  const url = new URL(req.url, 'http://local');
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // drop "api"
  const q = url.searchParams;
  const country = /^[a-z]{2}$/.test(q.get('country') || '') ? q.get('country') : 'in';
  const id = parts[1];
  try {
    if (parts[0] === 'viewers') return await handleViewers(req, res, parts, q, country);
    // Full songs and YouTube playlists need a profile (name + age), like the app itself.
    if (['yt', 'ytplaylists', 'ytplaylist', 'ytvideos', 'ytalt', 'yttalks', 'ytepisodes'].includes(parts[0]) && !isViewer(req.headers['x-viewer'])) {
      return send(res, 401, { error: 'Please tell us your name and age to listen' });
    }
    switch (parts[0]) {
      case 'config':
        return send(res, 200, { youtube: youtubeEnabled(), version: buildVersion() });
      case 'charts':
        return send(res, 200, await charts(country), 600);
      case 'findsong': {
        const term = (q.get('q') || '').trim().slice(0, 160);
        if (!term) return send(res, 400, { error: 'Missing song' });
        return send(res, 200, await catalog.findSong(term, country), 3600);
      }
      case 'search': {
        const term = (q.get('q') || '').trim().slice(0, 100);
        if (term.length < 1) return send(res, 400, { error: 'Type something to search' });
        const found = await search(term, country);
        // Neevora Originals that match come first.
        const mine = searchOriginals(term);
        if (!mine.length) return send(res, 200, found, 600);
        const ownArtists = [...new Map(mine.map((t) => [t.artistId, { id: t.artistId, name: t.artist, genre: 'Neevora Original', photo: t.artwork }])).values()];
        return send(
          res,
          200,
          {
            songs: [...mine, ...found.songs],
            artists: [...ownArtists, ...found.artists],
            albums: [{ id: ALBUM_ID, title: 'Neevora Originals', artist: mine[0].artist, artistId: mine[0].artistId, artwork: mine[0].artwork, year: mine[0].year }, ...found.albums],
          },
          60,
        );
      }
      case 'originals':
        return send(res, 200, { tracks: originalTracks() }, 60);
      case 'audius':
        return send(res, 200, { tracks: await audius.trending(q.get('genre') || 'All'), genres: AUDIUS_GENRES }, 1800);
      case 'audius-search': {
        const term = (q.get('q') || '').trim().slice(0, 80);
        return send(res, 200, { tracks: term.length >= 2 ? await audius.search(term) : [] }, 1800);
      }
      case 'audius-mood': {
        const ask = { query: (q.get('q') || '').slice(0, 60), genre: (q.get('genre') || '').slice(0, 30), mood: (q.get('mood') || '').slice(0, 30) };
        return send(res, 200, { tracks: await audius.mood(ask) }, 3600);
      }
      case 'audius-match': {
        const song = { title: (q.get('title') || '').slice(0, 200), artist: (q.get('artist') || '').slice(0, 200), duration: Number(q.get('duration')) || 0 };
        return send(res, 200, { track: await audius.match(song) }, 3600);
      }
      case 'album':
        if (id === ALBUM_ID) {
          const a = originalAlbum();
          return a ? send(res, 200, a, 60) : send(res, 404, { error: 'Album not found' });
        }
        if (!/^\d+$/.test(id || '')) return send(res, 400, { error: 'Bad album id' });
        return send(res, 200, await album(id, country), 3600);
      case 'artist':
        if (/^own-[a-z0-9-]+$/.test(id || '')) {
          const a = originalArtist(id);
          return a ? send(res, 200, a, 60) : send(res, 404, { error: 'Artist not found' });
        }
        if (!/^\d+$/.test(id || '')) return send(res, 400, { error: 'Bad artist id' });
        return send(res, 200, await artist(id, country), 3600);
      case 'latest': {
        const ids = (q.get('ids') || '').split(',').filter((x) => /^\d{1,12}$/.test(x)).slice(0, 10);
        return send(res, 200, await latest(ids, country), 3600);
      }
      case 'yt': {
        const trackId = q.get('id') || '';
        const title = (q.get('title') || '').slice(0, 200);
        const artistName = (q.get('artist') || '').slice(0, 200);
        if (!/^(\d+|sp:[A-Za-z0-9]{22}|tx:[a-f0-9]{16})$/.test(trackId) || !title) return send(res, 400, { error: 'Missing song details' });
        const result = await findVideos({
          id: trackId,
          title,
          artist: artistName,
          duration: Number(q.get('duration')) || 0,
          prefer: q.get('prefer') === 'video' ? 'video' : 'art',
        });
        return send(res, 200, result);
      }
      case 'radio': {
        const name = (q.get('name') || '').trim().slice(0, 80);
        if (!name) return send(res, 400, { error: 'Missing artist' });
        const itunesId = /^\d+$/.test(q.get('artistId') || '') ? q.get('artistId') : null;
        const r = await radio(name, country, itunesId);
        // Built while the photo lookup was failing? Fill it in now.
        if (!r.photo) {
          const info = await artistInfo(r.name).catch(() => null);
          if (info) Object.assign(r, { photo: info.photo, related: r.related.length ? r.related : info.related });
        }
        return send(res, 200, r, r.photo ? 1800 : 0);
      }
      case 'radios':
        return send(res, 200, { radios: await popularRadios(country) }, 1800);
      case 'artist-info': {
        const name = (q.get('name') || '').trim().slice(0, 80);
        if (!name) return send(res, 400, { error: 'Missing artist' });
        let info;
        try {
          info = await artistInfo(name);
        } catch {
          // Lookup failed (not "no photo"): don't let anyone remember this answer.
          return send(res, 503, { error: 'Artist photo unavailable right now' });
        }
        // A photo is kept for a day; "no photo found" only for an hour.
        return send(res, 200, { name, photo: info?.photo || null }, info?.photo ? 86400 : 3600);
      }
      case 'ytplaylists': {
        if (!youtubeEnabled()) return send(res, 200, { playlists: [], disabled: true, categories: PLAYLIST_CATEGORIES });
        const term = (q.get('q') || '').trim().slice(0, 80);
        const playlists = term ? await searchPlaylists(term) : await featuredPlaylists(q.get('category') || 'top');
        return send(res, 200, { playlists, categories: PLAYLIST_CATEGORIES }, 3600);
      }
      case 'ytvideos': {
        if (!youtubeEnabled()) return send(res, 503, { error: 'YouTube is not available' });
        return send(res, 200, await videoTracks((q.get('ids') || '').split(',').slice(0, 50)), 1800);
      }
      case 'ytalt': {
        const videoId = q.get('id') || '';
        const title = (q.get('title') || '').slice(0, 200);
        if (!youtubeEnabled()) return send(res, 200, { videoIds: [] });
        if (!/^[\w-]{11}$/.test(videoId) || !title) return send(res, 400, { error: 'Missing video details' });
        return send(res, 200, await replacementVideos({ videoId, title, artist: (q.get('artist') || '').slice(0, 120), duration: Number(q.get('duration')) || 0 }));
      }
      case 'ytplaylist': {
        if (!/^[\w-]{10,64}$/.test(id || '')) return send(res, 400, { error: 'Bad playlist id' });
        return send(res, 200, await playlistTracks(id), 1800);
      }
      // Podcasts & talks from YouTube (core/talks.js).
      case 'yttalks': {
        if (!youtubeEnabled()) return send(res, 200, { playlists: [], disabled: true, categories: TALK_CATEGORIES });
        return send(res, 200, { playlists: await talks.featuredTalks(q.get('category') || ''), categories: TALK_CATEGORIES }, 3600);
      }
      case 'ytepisodes': {
        if (!youtubeEnabled()) return send(res, 200, { episodes: [], disabled: true });
        const term = (q.get('q') || '').trim().slice(0, 80);
        if (!term) return send(res, 400, { error: 'Type something to search' });
        return send(res, 200, await talks.searchEpisodes(term, q.get('length') === 'medium' ? 'medium' : 'long'), 3600);
      }
      // Open podcasts (RSS): Apple's directory and the feeds themselves (core/podcasts.js).
      case 'podcasts': {
        if (id === 'top') return send(res, 200, { podcasts: await directory.top(country) }, 3600);
        if (id === 'search') {
          const term = (q.get('q') || '').trim().slice(0, 100);
          return send(res, 200, { podcasts: term.length >= 2 ? await directory.search(term, country) : [] }, 600);
        }
        if (id === 'feed') {
          const pid = /^(\d{1,15}|[a-f0-9]{16})$/.test(q.get('id') || '') ? q.get('id') : null;
          let feed = q.get('url') || '';
          if (!feed && /^\d+$/.test(pid || '')) feed = (await directory.lookup(pid, country))?.feed || '';
          if (!feed) return send(res, 404, { error: "Couldn't find this podcast's feed" });
          return send(res, 200, await podcastFeed(feed, pid), 600);
        }
        return send(res, 404, { error: 'Unknown endpoint' });
      }
      case 'feedback': {
        if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed' });
        return send(res, 200, saveFeedback(await readBody(req), clientIp(req)));
      }
      case 'lyrics': {
        const trackId = q.get('id') || '';
        const title = (q.get('title') || '').slice(0, 200);
        if (trackId.startsWith('own:')) return send(res, 200, originalLyrics(trackId));
        // Independent Audius songs are rarely in the lyrics database; a title match would show someone else's words.
        if (trackId.startsWith('aud:')) return send(res, 200, { versions: [], instrumental: false });
        if (trackId.startsWith('pod:')) return send(res, 200, { versions: [], instrumental: false }); // podcast episodes have no lyrics
        if (!/^(\d+|yt:[\w-]{11}|aud:[\w-]{1,40})$/.test(trackId) || !title) return send(res, 400, { error: 'Missing song details' });
        const result = await findLyrics({
          id: trackId,
          title,
          artist: (q.get('artist') || '').slice(0, 200),
          album: (q.get('album') || '').slice(0, 200),
          duration: Number(q.get('duration')) || 0,
          genre: (q.get('genre') || '').slice(0, 60),
        });
        return send(res, 200, result, result.versions.length ? 3600 : 0);
      }
      default:
        return send(res, 404, { error: 'Unknown endpoint' });
    }
  } catch (err) {
    // Never print a viewer's private ID in the server log.
    const where = parts[0] === 'viewers' ? '/api/viewers' : url.pathname;
    if (!err.status || err.status >= 500) console.error(`[api] ${where}:`, err.message);
    const status = [400, 401, 403, 404, 405, 413, 429].includes(err.status) ? err.status : 502;
    return send(res, status, { error: err.message || 'Something went wrong' });
  }
}
