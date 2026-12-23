// Listen together: start a room or join one with its code (or QR / link).
import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { QrCode } from '../components/ShareDialog.jsx';
import { Spinner } from '../components/common.jsx';
import { useStore } from '../lib/store.js';
import { player } from '../state/player.js';
import { joinRoom, leave, react, roomLink, setPerms, startRoom, suggest, syncAgain, together } from '../state/together.js';
import { toast } from '../state/ui.js';

const EMOJI = ['🔥', '❤️', '😍', '🕺', '😂', '👏'];

// What the host can let friends do.
const PERMS = [
  { id: 'play', icon: 'play', title: 'Play and pause', hint: 'Friends can stop and start the music for everyone.', can: 'Play and pause' },
  { id: 'change', icon: 'next', title: 'Change the song', hint: 'Friends can skip, go back or play any song.', can: 'Change the song' },
  { id: 'seek', icon: 'clock', title: 'Move within the song', hint: 'Friends can jump to another moment in the song.', can: 'Move within the song' },
  { id: 'queue', icon: 'queue', title: 'Add to the queue', hint: 'Friends can add songs, and remove ones coming up.', can: 'Add to the queue' },
];

function FriendControls({ perms }) {
  const all = PERMS.every((p) => perms[p.id]);
  const everything = (on) => setPerms(Object.fromEntries(PERMS.map((p) => [p.id, on])));
  return (
    <section className="panel together-perms">
      <div className="together-perms-head">
        <h2>What friends can do</h2>
        <button className="btn" onClick={() => everything(!all)}>
          {all ? 'Only me' : 'Allow everything'}
        </button>
      </div>
      {PERMS.map((p) => (
        <label key={p.id} className="set-row">
          <span className="together-perm-icon">
            <Icon name={p.icon} size={18} />
          </span>
          <span className="set-text">
            <span className="set-title">{p.title}</span>
            <span className="set-hint">{p.hint}</span>
          </span>
          <span className="toggle">
            <input type="checkbox" checked={perms[p.id]} onChange={(e) => setPerms({ [p.id]: e.target.checked })} aria-label={'Friends can: ' + p.title} />
            <span className="toggle-track" />
          </span>
        </label>
      ))}
    </section>
  );
}

function MyControls({ perms }) {
  return (
    <div className="together-can" aria-label="What you can do in this room">
      {PERMS.map((p) => (
        <span key={p.id} className={'together-can-item' + (perms[p.id] ? ' on' : '')} title={perms[p.id] ? 'Allowed by the host' : 'Only the host can do this'}>
          <Icon name={perms[p.id] ? 'check' : 'close'} size={14} /> {p.can}
          <span className="sr-only">{perms[p.id] ? ': allowed' : ': host only'}</span>
        </span>
      ))}
    </div>
  );
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Link copied');
  } catch {
    toast(text);
  }
}

export default function Together({ code }) {
  const t = useStore(together);
  const track = useStore(player, (s) => s.queue[s.index]);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  // Opened from a link (#/together/CODE): join that room.
  useEffect(() => {
    if (code && !(t.code === code.toUpperCase() && t.status !== 'idle')) {
      try {
        joinRoom(code);
      } catch (e) {
        toast(e.message);
      }
    }
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = t.status === 'live' || (t.status === 'connecting' && t.code);
  if (!live) {
    return (
      <div className="page n2 together-page">
        <h1 className="page-title">Listen together</h1>
        <p className="muted page-lead">Hear the same song at the same moment with friends, wherever they are. Each phone plays the music itself; friends can add songs to the queue.</p>
        {t.status === 'ended' && <p className="note">That room has ended.</p>}
        {t.error && <p className="note">{t.error}</p>}
        <div className="together-start">
          <button
            className="btn btn--accent together-big"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await startRoom();
              } catch (e) {
                toast(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Spinner size={18} /> : <Icon name="users" size={20} />} Start a room
          </button>
          <span className="muted small">or join a friend's</span>
          <form
            className="join-form"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                joinRoom(typed);
              } catch (err) {
                toast(err.message);
              }
            }}
          >
            <input value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} placeholder="Room code (6 letters)" maxLength={7} aria-label="Room code" autoCapitalize="characters" />
            <button className="btn" type="submit" disabled={typed.replace(/\W/g, '').length !== 6}>
              Join
            </button>
          </form>
        </div>
      </div>
    );
  }

  const host = t.role === 'host';
  const link = roomLink(t.code);
  return (
    <div className="page n2 together-page">
      <h1 className="page-title">{host ? 'Your room' : `Listening with ${t.host || 'friends'}`}</h1>
      <div className="together-card">
        <div className="together-code">
          <small>Room code</small>
          <b aria-label={t.code}>
            {[...(t.code || '')].map((c, k) => (
              <span key={k + c} style={{ '--k': k }} aria-hidden="true">
                {c}
              </span>
            ))}
          </b>
          {t.status === 'connecting' && (
            <span className="muted small">
              <Spinner size={12} /> Connecting…
            </span>
          )}
        </div>
        {host && (
          <>
            <QrCode text={link} size={150} />
            <div className="together-actions">
              <button className="btn" onClick={() => copy(link)}>
                <Icon name="link" size={16} /> Copy invite link
              </button>
              {navigator.share && (
                <button className="btn" onClick={() => navigator.share({ title: 'Listen with me on Neevora', text: `Join my Neevora room: ${t.code}`, url: link }).catch(() => {})}>
                  Share
                </button>
              )}
            </div>
            <p className="muted small">Whatever you play now, your friends hear too.</p>
          </>
        )}
        {!host && (
          <>
            {!t.hostHere && <p className="note">The host stepped away. The music continues when they're back.</p>}
            {!t.following ? (
              <button className="btn btn--accent" onClick={syncAgain}>
                <Icon name="refresh" size={16} /> Sync with the room
              </button>
            ) : (
              <p className="muted small">You hear what {t.host || 'the host'} plays. {t.perms.queue || t.perms.change ? 'The buttons you may use work for everyone in the room.' : 'Only the host controls the music right now.'}</p>
            )}
            <MyControls perms={t.perms} />
            {track && !t.following && t.perms.queue && (
              <button className="btn" onClick={() => suggest(track)}>
                <Icon name="plus" size={16} /> Add “{track.title}” to the room
              </button>
            )}
          </>
        )}
      </div>

      {host && <FriendControls perms={t.perms} />}

      <section className="section">
        <div className="section-head">
          <h2>In the room · {t.members.length}</h2>
        </div>
        <div className="chips">
          {t.members.map((m) => (
            <span key={m.id} className="chip">
              {m.role === 'host' ? '👑 ' : ''}
              {m.name}
            </span>
          ))}
        </div>
      </section>

      <div className="together-react" role="group" aria-label="Send a reaction">
        {EMOJI.map((e) => (
          <button key={e} onClick={() => react(e)} aria-label={'React ' + e}>
            {e}
          </button>
        ))}
      </div>
      <div className="together-floats" aria-live="polite">
        {t.reactions.map((r) => (
          <span key={r.id} className="together-float">
            {r.emoji} <small>{r.from}</small>
          </span>
        ))}
      </div>

      <button className="btn together-leave" onClick={() => leave()}>
        {host ? 'End room' : 'Leave room'}
      </button>
    </div>
  );
}
