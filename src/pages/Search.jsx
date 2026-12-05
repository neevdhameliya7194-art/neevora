import { useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { Card, Shelf } from '../components/Card.jsx';
import { ArtistPhoto, ErrorState, Empty, Spinner } from '../components/common.jsx';
import { MoodGrid } from './Home.jsx';
import { DiscoveryDial } from './Discover.jsx';
import { FreeMusicResults } from './FreeMusic.jsx';
import { api, useApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { replace } from '../lib/router.js';
import { addSearch, clearSearches, library } from '../state/library.js';
import { settings } from '../state/settings.js';
import { playList } from '../state/player.js';
import { playAlbum, playArtist } from '../state/actions.js';
import { parseCommand, LANGS, MOODS } from '../../core/moods.js';
import { runCommand, useVoice, VOICE_LANGS } from './Moods.jsx';
import { openMenu, toast } from '../state/ui.js';
import { HAS_CLOUD } from '../lib/server.js';
import { PodcastResults } from '../components/PodcastShelves.jsx';

// "Which song goes like…": a remembered line of lyrics -> the song (AI, checked
// against the real lyrics in the Neevora cloud), then the playable song.
function LyricsFinder({ q }) {
  // { q, busy } | { q, songs } | { q, error }: always for one search, so an
  // answer that arrives after the words changed is never shown under the new ones.
  const [found, setFound] = useState(null);
  const state = found?.q === q ? (found.busy ? 'busy' : found) : null;
  const words = q.trim().split(/\s+/).length;
  if (!HAS_CLOUD || words < 3) return null;
  const run = async () => {
    setFound({ q, busy: true });
    try {
      const r = await api.aiFind(q);
      setFound((f) => (f?.q === q ? { q, songs: r.songs || [] } : f));
    } catch (e) {
      setFound((f) => (f?.q === q ? { q, error: e.message || 'Could not search lyrics right now' } : f));
    }
  };
  const play = async (s) => {
    try {
      const found = await api.findSong(`${s.title} ${s.artist}`);
      const list = Array.isArray(found) ? found : found?.songs || (found ? [found] : []);
      if (!list.length) return toast(`Couldn't find "${s.title}" to play`);
      playList(list.slice(0, 1), 0, 'lyricsfind:' + q);
    } catch (e) {
      toast(e.message);
    }
  };
  return (
    <section className="lyrics-finder">
      {state === null && (
        <button type="button" className="mood-suggest lyrics-finder-ask" onClick={run}>
          <span className="mood-suggest-play">
            <Icon name="mic" size={18} />
          </span>
          <span>
            <b>Is this a line from a song?</b>
            <small>Find the song from its lyrics</small>
          </span>
        </button>
      )}
      {state === 'busy' && (
        <p className="muted lyrics-finder-busy">
          <Spinner size={16} /> Looking through lyrics…
        </p>
      )}
      {state?.error && <p className="note">{state.error}</p>}
      {state?.songs && (
        <div className="panel lyrics-finder-results">
          <h3>{state.songs.length ? 'Songs with these lyrics' : 'No song found with these words'}</h3>
          {state.songs.map((s) => (
            <button key={s.title + s.artist} type="button" className="lyrics-finder-row" onClick={() => play(s)}>
              <Icon name="play" size={16} />
              <span>
                <b>{s.title}</b>
                <small>
                  {s.artist}
                  {s.checked ? ' · lyrics match' : ' · maybe'}
                </small>
              </span>
            </button>
          ))}
          {!state.songs.length && <small className="muted">Try a different line, or the chorus.</small>}
        </div>
      )}
    </section>
  );
}

// "sad songs", "udaas gaane", "ગરબા": offer the mood mix above the results.
function MoodSuggestion({ q }) {
  const c = parseCommand(q);
  if (!c) return null;
  const m = MOODS[c.mood];
  const label = [c.extra, m.name, c.lang && !m.lang ? LANGS[c.lang].name : null].filter(Boolean).join(' · ');
  return (
    <button type="button" className="mood-suggest" style={{ '--mood': m.color }} onClick={() => runCommand(q)}>
      <span className="mood-suggest-play">
        <Icon name="play" size={18} />
      </span>
      <span>
        <b>Play a {label} mix</b>
        <small>Made for you from what you like and skip</small>
      </span>
    </button>
  );
}

function TopResult({ q, data }) {
  const term = q.toLowerCase();
  const artist = data.artists.find((a) => a.name.toLowerCase() === term) || (data.artists[0]?.name.toLowerCase().includes(term) ? data.artists[0] : null);
  if (artist) {
    return (
      <a className="top-result" href={'#/artist/' + artist.id}>
        <ArtistPhoto name={artist.name} size={92} />
        <h3>{artist.name}</h3>
        <span className="pill">Artist</span>
        <button
          className="card-play"
          aria-label={`Play ${artist.name}`}
          onClick={(e) => {
            e.preventDefault();
            playArtist(artist.id);
          }}
        >
          <Icon name="play" size={20} />
        </button>
      </a>
    );
  }
  const song = data.songs[0];
  if (!song) return null;
  return (
    <a className="top-result" href={'#/album/' + song.albumId}>
      <img src={song.artwork} alt="" />
      <h3>{song.title}</h3>
      <span className="muted">
        <span className="pill">Song</span> {song.artist}
      </span>
      <button
        className="card-play"
        aria-label={`Play ${song.title}`}
        onClick={(e) => {
          e.preventDefault();
          playList(data.songs, 0, 'search:' + q);
        }}
      >
        <Icon name="play" size={20} />
      </button>
    </a>
  );
}

export default function Search({ routeQ }) {
  const [q, setQ] = useState(routeQ);
  const [dq, setDq] = useState(routeQ.trim());
  const [allSongs, setAllSongs] = useState(false);
  const written = useRef(routeQ);
  const input = useRef(null);
  const country = useStore(settings, (s) => s.country);
  const searches = useStore(library, (s) => s.searches);
  const voice = useVoice();
  const [hearing, setHearing] = useState(false);
  const listenIn = async (lang) => {
    setHearing(true);
    try {
      const said = (await voice.listen(lang, 'Say a song, artist or mood')).trim();
      if (!said) return;
      if (runCommand(said)) return; // "play sad songs": the mood mix
      setQ(said.replace(/^(play|search|bajao|sunao|chalao)\s+/i, ''));
    } catch (e) {
      toast(e.message || "Speech isn't available right now");
    } finally {
      setHearing(false);
    }
  };
  const speak = (e) =>
    openMenu(
      e,
      VOICE_LANGS.map(([code, label]) => ({ icon: 'mic', label: 'Speak in ' + label, onClick: () => listenIn(code) })),
    );

  // A mood tile or link changed the URL: follow it.
  useEffect(() => {
    if (routeQ !== written.current) {
      written.current = routeQ;
      setQ(routeQ);
      setDq(routeQ.trim());
    }
  }, [routeQ]);

  useEffect(() => {
    const t = setTimeout(() => {
      const term = q.trim();
      setDq(term);
      setAllSongs(false);
      written.current = term;
      replace('/search' + (term ? '?q=' + encodeURIComponent(term) : ''));
    }, 400);
    return () => clearTimeout(t);
  }, [q]);

  // On a computer the search box is ready to type in. On a phone or tablet the
  // keyboard waits until the box is tapped (it would cover the Explore page).
  useEffect(() => {
    if (!routeQ && matchMedia('(hover: hover) and (pointer: fine)').matches) input.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const key = dq.length >= 2 ? `search:${country}:${dq.toLowerCase()}` : null;
  const { data, loading, error, retry } = useApi(key, () => api.search(dq));

  return (
    <div className="page search">
      <form
        className="search-box"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setDq(q.trim());
          addSearch(q);
          input.current?.blur();
        }}
      >
        <Icon name="search" size={20} />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Songs, artists, albums…"
          aria-label="Search music"
          enterKeyHint="search"
          autoComplete="off"
        />
        {loading && <Spinner size={18} />}
        {voice.ok && !q && (
          <button
            type="button"
            className="icon-btn search-mic"
            aria-label="Search by voice"
            title="Search by voice (hold for other languages)"
            disabled={hearing}
            onClick={() => listenIn('en-IN')}
            onContextMenu={(e) => {
              e.preventDefault();
              speak(e);
            }}
          >
            {hearing ? <Spinner size={18} /> : <Icon name="mic" size={20} />}
          </button>
        )}
        {q && !loading && (
          <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => (setQ(''), input.current?.focus())}>
            <Icon name="close" size={18} />
          </button>
        )}
      </form>

      {dq && <MoodSuggestion q={dq} />}
      {dq && <LyricsFinder q={dq} />}

      {!key && (
        <>
          {searches.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2>Recent searches</h2>
                <button className="link-btn" onClick={clearSearches}>
                  Clear
                </button>
              </div>
              <div className="chips">
                {searches.map((s) => (
                  <button key={s} className="chip" onClick={() => setQ(s)}>
                    <Icon name="clock" size={14} /> {s}
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="section explore">
            <div className="section-head">
              <h2>Explore</h2>
            </div>
            <div className="explore-grid">
              <div className="panel explore-dial">
                <h3>Discovery Dial</h3>
                <DiscoveryDial compact />
                <p className="muted small">Sets how much new music Flow, Journeys and mood mixes bring you.</p>
              </div>
              <a className="focus-tile" href="#/journeys">
                <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#1098ad,#5f3dc4)' }}>
                  <Icon name="wave" size={22} />
                </span>
                <span>
                  <b>Music Journeys</b>
                  <small>Stress reset, deep focus, night drive…</small>
                </span>
                <Icon name="chevron-right" size={18} />
              </a>
              <a className="focus-tile" href="#/podcasts">
                <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#d935c6,#e8590c)' }}>
                  <Icon name="mic" size={22} />
                </span>
                <span>
                  <b>Podcasts &amp; talks</b>
                  <small>Stories, horror, spiritual talks, comedy…</small>
                </span>
                <Icon name="chevron-right" size={18} />
              </a>
            </div>
          </section>
          <section className="section">
            <div className="section-head">
              <h2>Browse all</h2>
            </div>
            <MoodGrid />
          </section>
        </>
      )}

      {error && <ErrorState message={error} retry={retry} />}

      {data && data.songs.length === 0 && data.artists.length === 0 && (
        <Empty icon="search" title={`No results for "${dq}"`}>
          Check the spelling, or try fewer or different words.
        </Empty>
      )}
      {data && data.songs.length === 0 && data.artists.length === 0 && <PodcastResults q={dq} />}

      {data && (data.songs.length > 0 || data.artists.length > 0) && (
        <div className="results" onClickCapture={() => addSearch(dq)}>
          <div className="results-top">
            <section>
              <h2>Top result</h2>
              <TopResult q={dq} data={data} />
            </section>
            {data.songs.length > 0 && (
              <section className="results-songs">
                <div className="section-head">
                  <h2>Songs</h2>
                </div>
                <TrackList tracks={data.songs.slice(0, 4)} source={'search:' + dq} header={false} showAlbum={false} numbered={false} />
              </section>
            )}
          </div>

          {data.artists.length > 0 && (
            <Shelf title="Artists">
              {data.artists.map((a) => (
                <Card key={a.id} to={'/artist/' + a.id} title={a.name} subtitle={a.genre || 'Artist'} round avatar onPlay={() => playArtist(a.id)} />
              ))}
            </Shelf>
          )}

          {data.albums.length > 0 && (
            <Shelf title="Albums & singles">
              {data.albums.map((a) => (
                <Card key={a.id} to={'/album/' + a.id} image={a.artwork} title={a.title} subtitle={`${a.year} · ${a.artist}`} onPlay={() => playAlbum(a.id)} />
              ))}
            </Shelf>
          )}

          <PodcastResults q={dq} />

          <FreeMusicResults q={dq} />

          {data.songs.length > 4 && (
            <section className="section">
              <div className="section-head">
                <h2>All songs</h2>
                <button className="btn btn--accent" onClick={() => playList(data.songs, 0, 'search:' + dq)}>
                  <Icon name="play" size={16} /> Play all
                </button>
              </div>
              <TrackList tracks={allSongs ? data.songs : data.songs.slice(0, 15)} source={'search:' + dq} />
              {data.songs.length > 15 && (
                <button className="link-btn more" onClick={() => setAllSongs(!allSongs)}>
                  {allSongs ? 'Show less' : `Show all ${data.songs.length}`}
                </button>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
