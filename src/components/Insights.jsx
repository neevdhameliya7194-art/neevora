// Weekly listening stats and the Music DNA, on the profile page.
// Worked out from the listening history (core/insights.js), on this device.
import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import TrackList from './TrackList.jsx';
import { viewersApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { library } from '../state/library.js';
import { onPlaysChanged } from '../state/profile.js';

const asTrack = (p) => ({
  id: p.trackId,
  videoId: p.trackId?.startsWith('yt:') ? p.trackId.slice(3) : undefined,
  title: p.title,
  artist: p.artist,
  artistId: p.artistId,
  album: p.album,
  albumId: p.albumId,
  artwork: p.artwork,
  preview: p.preview,
  duration: p.duration,
  genre: p.genre,
  year: p.year,
});

function useInsights(viewerId) {
  const liked = useStore(library, (s) => s.liked);
  const [st, setSt] = useState({ data: null, error: null });
  const [n, setN] = useState(0);
  useEffect(() => onPlaysChanged(() => setN((x) => x + 1)), []);
  useEffect(() => {
    if (!viewerId) return;
    let alive = true;
    const genres = liked.slice(0, 200).map((t) => ({ genre: t.genre || '' }));
    viewersApi.insights(viewerId, genres).then(
      (data) => alive && setSt({ data, error: null }),
      (e) => alive && setSt({ data: null, error: e.message }),
    );
    return () => {
      alive = false;
    };
  }, [viewerId, n, liked.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return st;
}

// One bar per day: minutes listened (a single measure, one colour, hover for the value).
function WeekBars({ days }) {
  const max = Math.max(1, ...days.map((d) => d.minutes));
  return (
    <figure className="week-bars" aria-label="Minutes listened each day this week">
      <div className="week-plot">
        {days.map((d) => (
          <div key={d.label} className="week-col" title={`${d.label}: ${d.minutes} min, ${d.plays} song${d.plays === 1 ? '' : 's'}`}>
            <span className="week-val">{d.minutes ? d.minutes : ''}</span>
            <span className="week-bar" style={{ height: `${Math.max(d.minutes ? 4 : 0, (d.minutes / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="week-axis" aria-hidden="true">
        {days.map((d) => (
          <span key={d.label}>{d.label}</span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Minutes listened each day this week</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.label}>
              <th>{d.label}</th>
              <td>{d.minutes} minutes</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

// Shares of a whole (genres, languages ...): labelled bars, values in text.
function ShareList({ title, items }) {
  if (!items?.length) return null;
  return (
    <div className="dna-block">
      <h3>{title}</h3>
      <ul className="share-list">
        {items.map((x) => (
          <li key={x.name}>
            <span className="share-name">{x.name}</span>
            <span className="share-track">
              <i style={{ width: Math.max(2, x.share) + '%' }} />
            </span>
            <span className="share-val">{x.share}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Meter({ label, value, hint }) {
  return (
    <div className="dna-meter" title={hint}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

export default function Insights({ viewerId }) {
  const { data, error } = useInsights(viewerId);
  if (error || !data) return null;
  const w = data.week;
  const dna = data.dna;
  const change = w.change == null ? null : w.change;
  return (
    <>
      <section className="section insights">
        <div className="section-head">
          <h2>This week</h2>
          <span className="muted small">Since Monday</span>
        </div>
        <div className="week-stats">
          <div>
            <b>{w.minutes}</b>
            <span>minutes</span>
            {change != null && (
              <em className={change >= 0 ? 'up' : 'down'}>
                {change >= 0 ? '▲' : '▼'} {Math.abs(change)}% vs last week
              </em>
            )}
          </div>
          <div>
            <b>{w.plays}</b>
            <span>songs</span>
          </div>
          <div>
            <b>{w.artists}</b>
            <span>artists</span>
          </div>
          <div>
            <b>{w.streak}</b>
            <span>day streak</span>
          </div>
        </div>
        {w.plays > 0 ? <WeekBars days={w.days} /> : <p className="muted small">Nothing played yet this week. Songs count after 30 seconds of listening.</p>}
        {w.topArtists.length > 0 && (
          <p className="muted small week-top">
            Top this week: {w.topArtists.slice(0, 3).map((a) => `${a.name} (${a.count})`).join(', ')}
          </p>
        )}
        {w.topSongs.length > 0 && <TrackList tracks={w.topSongs.map(asTrack)} source="profile:week" header={false} showAlbum={false} />}
      </section>

      <section className="section dna">
        <div className="section-head">
          <h2>
            <Icon name="wave" size={20} /> Your Music DNA
          </h2>
        </div>
        {!dna.ready ? (
          <p className="muted small">Play a few more songs and your Music DNA appears here ({dna.plays} of 5 so far).</p>
        ) : (
          <>
            <ul className="dna-lines">
              {dna.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <div className="dna-meters">
              <Meter label="Explorer" value={dna.explorer} hint="How many different artists you play (0–100)" />
              <Meter label="Loyalty" value={dna.loyalty + '%'} hint={`Share of your plays that are ${dna.topArtist}`} />
              <Meter label="Repeats" value={dna.repeat + '%'} hint="Share of your plays that are songs you've heard 3 or more times" />
              {dna.avgSongMinutes && <Meter label="Avg song" value={dna.avgSongMinutes + ' min'} hint="Average length of the songs you play" />}
            </div>
            <div className="dna-grid">
              <ShareList title="Languages" items={dna.languages} />
              <ShareList title="Genres" items={dna.genres} />
              <ShareList title="Moods" items={dna.moods} />
              <ShareList title="Eras" items={dna.eras} />
            </div>
            <p className="muted small">Worked out on your device from your last {dna.plays} plays.</p>
          </>
        )}
      </section>
    </>
  );
}
