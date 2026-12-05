import { useCallback, useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import TrackList from '../components/TrackList.jsx';
import { Hero } from '../components/Hero.jsx';
import { Avatar, Bars, ErrorState, Link, PageSkeleton } from '../components/common.jsx';
import { viewersApi } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { deleteProfile, forgetIfMissing, listeningNow, onPlaysChanged, profile, updateProfile } from '../state/profile.js';
import { player, playList } from '../state/player.js';
import { toast } from '../state/ui.js';
import Insights from '../components/Insights.jsx';
import { signOut } from '../state/account.js';

// Which account this profile signs in with, and signing out on this device.
function SignedInAs() {
  const account = useStore(profile, (p) => p.account);
  if (!account) return null;
  const how = account.provider === 'google.com' ? 'Google' : 'email';
  return (
    <div className="panel danger-zone signed-in-as">
      <div>
        <b>Signed in with {how}</b>
        <p className="muted small">{account.email || 'Your account'} · your profile works on any device you sign in on.</p>
      </div>
      <button
        className="btn"
        onClick={async () => {
          if (!confirm('Sign out of Neevora on this device? Your liked songs and playlists stay on this device.')) return;
          await signOut();
          location.hash = '/';
        }}
      >
        <Icon name="user" size={16} /> Sign out
      </button>
    </div>
  );
}

// A history entry back into a playable song.
const asTrack = (p) => ({
  id: p.trackId,
  videoId: p.trackId.startsWith('yt:') ? p.trackId.slice(3) : undefined,
  title: p.title,
  artist: p.artist,
  artistId: p.artistId,
  album: p.album,
  albumId: p.albumId,
  artwork: p.artwork,
  preview: p.preview,
  duration: p.duration,
});

const dayLabel = (iso) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
};
const clockTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function Stat({ value, label, icon }) {
  return (
    <div className="stat">
      <Icon name={icon} size={18} />
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

function EditForm({ data, onDone }) {
  const [name, setName] = useState(data.name);
  const [age, setAge] = useState(String(data.age));
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="profile-edit"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await updateProfile({ name: name.trim(), age: Number(age) });
          toast('Profile updated');
          onDone(true);
        } catch (err) {
          toast(err.message);
          setBusy(false);
        }
      }}
    >
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
      </label>
      <label className="field">
        <span>Age</span>
        <input value={age} onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" />
      </label>
      <div className="profile-edit-actions">
        <button className="btn btn--accent" disabled={busy}>
          Save
        </button>
        <button type="button" className="btn" onClick={() => onDone(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function Profile() {
  const { id } = useStore(profile);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const nowId = useStore(player, (s) => s.queue[s.index]?.id);
  const playing = useStore(player, (s) => s.playing);

  const refresh = useCallback(() => {
    if (!id) return;
    viewersApi.get(id).then(
      (d) => {
        setData(d);
        setError(null);
      },
      (e) => {
        forgetIfMissing(e);
        setError(e.message);
      },
    );
  }, [id]);

  useEffect(refresh, [refresh]);
  useEffect(() => onPlaysChanged(refresh), [refresh]);

  if (!id) return null;
  if (error && !data) return <ErrorState message={error} retry={refresh} />;
  if (!data) return <PageSkeleton />;

  const { stats } = data;
  const now = listeningNow();
  const history = showAll ? data.history : data.history.slice(0, 40);
  const groups = [];
  for (const p of history) {
    const label = dayLabel(p.at);
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(p);
  }
  const allTracks = data.history.map(asTrack);
  const joined = new Date(data.joined).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <div className="page profile">
      <Hero
        round
        art={<Avatar name={data.name} size={200} />}
        kind="Profile"
        title={data.name}
        meta={
          <>
            <span>{data.age} years old</span>
            <span>Joined {joined}</span>
            <span>
              {stats.plays} song{stats.plays === 1 ? '' : 's'} played
            </span>
          </>
        }
      />

      <div className="action-row">
        {!editing && (
          <button className="btn" onClick={() => setEditing(true)}>
            <Icon name="edit" size={16} /> Edit profile
          </button>
        )}
      </div>
      {editing && (
        <EditForm
          data={data}
          onDone={(saved) => {
            setEditing(false);
            if (saved) refresh();
          }}
        />
      )}

      <div className="stats">
        <Stat icon="music" value={stats.plays} label="Songs played" />
        <Stat icon="clock" value={stats.minutes} label="Minutes listened" />
        <Stat icon="user" value={stats.artists} label="Artists" />
        <Stat icon="heart" value={stats.topArtists[0]?.name || '—'} label="Favourite artist" />
      </div>

      {stats.topArtists.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Your top artists</h2>
          </div>
          <div className="top-artists">
            {stats.topArtists.map((a, i) => (
              <div key={a.name} className="top-artist">
                <span className="rank">{i + 1}</span>
                <Avatar name={a.name} size={44} />
                <span className="ta-name">{a.name}</span>
                <span className="ta-bar">
                  <i style={{ width: (a.count / stats.topArtists[0].count) * 100 + '%' }} />
                </span>
                <span className="ta-count">
                  {a.count} play{a.count === 1 ? '' : 's'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="profile-links">
        <a className="focus-tile" href="#/stats">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#ff8a3d,#ff4fbf)' }}>
            <Icon name="chart" size={22} />
          </span>
          <span>
            <b>Stats & streaks</b>
            <small>Your streak, minutes and badges</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
        <a className="focus-tile" href="#/leaderboard">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#ffd166,#ff8a3d)' }}>
            <Icon name="users" size={22} />
          </span>
          <span>
            <b>Leaderboard</b>
            <small>Who listens most this week</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
        <a className="focus-tile" href="#/recap?p=wrapped">
          <span className="focus-tile-icon" style={{ background: 'linear-gradient(135deg,#ff4fbf,#8a3ffc)' }}>
            <Icon name="star" size={22} />
          </span>
          <span>
            <b>Neevora Wrapped</b>
            <small>Your year in music</small>
          </span>
          <Icon name="chevron-right" size={18} />
        </a>
      </div>

      <Insights viewerId={id} />

      {stats.topSongs.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>Your top songs</h2>
          </div>
          <TrackList tracks={stats.topSongs.map(asTrack)} source="profile:top" header={false} />
        </section>
      )}

      <section className="section">
        <div className="section-head">
          <h2>Listening history</h2>
          {allTracks.length > 0 && (
            <button className="btn btn--accent" onClick={() => playList(allTracks, 0, 'profile:history')}>
              <Icon name="play" size={16} /> Play again
            </button>
          )}
        </div>

        {now && (
          <div className="history-group">
            <h3>Listening now</h3>
            <div className="h-row is-now">
              <img src={now.track.artwork} alt="" />
              <span className="h-text">
                <b>{now.track.title}</b>
                <small>{now.track.artist}</small>
              </span>
              {playing && <Bars />}
            </div>
          </div>
        )}

        {groups.length === 0 && !now && (
          <p className="muted">Songs you listen to for at least 30 seconds will show up here.</p>
        )}

        {groups.map((g) => (
          <div key={g.label} className="history-group">
            <h3>{g.label}</h3>
            {g.items.map((p, k) => (
              <div
                key={p.at + k}
                className={'h-row' + (p.trackId === nowId ? ' is-current' : '')}
                onClick={() => playList([asTrack(p)], 0, 'profile:history:' + p.trackId)}
              >
                {p.artwork ? <img src={p.artwork} alt="" loading="lazy" /> : <span className="h-noart" />}
                <span className="h-text">
                  <b>{p.title}</b>
                  <small>
                    {p.artistId ? (
                      <Link to={'/artist/' + p.artistId} className="link-muted">
                        {p.artist}
                      </Link>
                    ) : (
                      p.artist
                    )}
                  </small>
                </span>
                <span className="h-time">{clockTime(p.at)}</span>
              </div>
            ))}
          </div>
        ))}
        {data.history.length > 40 && (
          <button className="link-btn more" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show less' : `Show all ${data.history.length}`}
          </button>
        )}
      </section>

      <section className="section">
        <SignedInAs />
        <div className="panel danger-zone">
          <div>
            <b>Delete my profile</b>
            <p className="muted small">Removes your name, age, email and listening history from Neevora's data sheet. This can't be undone.</p>
          </div>
          <button
            className="btn btn--danger"
            onClick={async () => {
              if (!confirm('Delete your profile and listening history? This cannot be undone.')) return;
              try {
                await deleteProfile();
                location.hash = '/';
              } catch (e) {
                toast(e.message);
              }
            }}
          >
            <Icon name="trash" size={16} /> Delete profile
          </button>
        </div>
      </section>
    </div>
  );
}
