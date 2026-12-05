import { useState } from 'react';
import Icon from './Icon.jsx';
import { Spinner } from './common.jsx';
import { api } from '../lib/api.js';
import { useStore } from '../lib/store.js';
import { parseHash } from '../lib/router.js';
import { profile } from '../state/profile.js';

const KINDS = [
  ['idea', 'Idea'],
  ['bug', 'Problem'],
  ['love', 'Love it'],
  ['other', 'Other'],
];
const RATING_WORDS = ['', 'Needs a lot of work', 'Could be better', "It's okay", 'Really good', 'Love it!'];

// Feedback from viewers lands in data/feedback.csv for the app's owner.
export default function Feedback() {
  const viewer = useStore(profile);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [kind, setKind] = useState('idea');
  const [message, setMessage] = useState('');
  const [state, setState] = useState('idle'); // idle | sending | sent
  const [error, setError] = useState('');

  if (state === 'sent') {
    return (
      <div className="fb-thanks">
        <span className="fb-thanks-icon">
          <Icon name="heart-fill" size={26} />
        </span>
        <b>Thank you{viewer.name ? `, ${viewer.name.split(' ')[0]}` : ''}!</b>
        <p className="muted small">Your feedback was sent. It really helps make Neevora better.</p>
        <button
          className="btn"
          onClick={() => {
            setState('idle');
            setMessage('');
            setRating(0);
          }}
        >
          Send more feedback
        </button>
      </div>
    );
  }

  const shown = hover || rating;
  return (
    <form
      className="fb"
      onSubmit={async (e) => {
        e.preventDefault();
        if (message.trim().length < 3) return setError('Please write a few words.');
        setState('sending');
        setError('');
        try {
          await api.feedback({
            rating: rating || null,
            kind,
            message: message.trim(),
            name: viewer.name || '',
            age: viewer.age || null,
            viewerId: viewer.id || '',
            screen: `${window.innerWidth}x${window.innerHeight} ${parseHash(location.hash).parts[0] || 'home'}`,
          });
          setState('sent');
        } catch (err) {
          setError(err.message);
          setState('idle');
        }
      }}
    >
      <div className="fb-row">
        <span className="fb-label">How do you like Neevora?</span>
        <div className="stars" role="radiogroup" aria-label="Rating" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              className={'star' + (n <= shown ? ' on' : '')}
              onMouseEnter={() => setHover(n)}
              onClick={() => setRating(n === rating ? 0 : n)}
            >
              <Icon name={n <= shown ? 'star-fill' : 'star'} size={26} />
            </button>
          ))}
          <span className="star-word">{RATING_WORDS[shown]}</span>
        </div>
      </div>

      <div className="fb-row">
        <span className="fb-label">What's it about?</span>
        <div className="chips">
          {KINDS.map(([k, label]) => (
            <button key={k} type="button" className={'chip' + (kind === k ? ' chip--on' : '')} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <label className="field">
        <span>Your feedback</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={2000}
          rows={5}
          placeholder={
            kind === 'bug'
              ? 'What went wrong? What were you doing when it happened?'
              : kind === 'idea'
                ? 'What would make Neevora better for you?'
                : 'Tell us anything…'
          }
        />
        <small className="fb-count">{message.length}/2000</small>
      </label>

      {error && (
        <p className="welcome-error" role="alert">
          {error}
        </p>
      )}
      <button className="btn btn--accent" disabled={state === 'sending'}>
        {state === 'sending' ? <Spinner size={16} /> : <Icon name="check" size={16} />} Send feedback
      </button>
      <p className="muted small fb-note">Sent with your name and age so the app's owner can follow up and improve Neevora.</p>
    </form>
  );
}
