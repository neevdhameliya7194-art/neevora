import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { Spinner } from './common.jsx';
import { cancelSignIn, completeProfile, confirmedEmail, createEmailAccount, resendEmail, signInWithEmail, signInWithGoogle } from '../state/account.js';

// Everyone signs in with Google or email. A brand-new account then tells us
// its name and age, which make the listener's profile.
export default function Welcome() {
  const [step, setStep] = useState('choose'); // choose | email | verify | details
  const [suggested, setSuggested] = useState('');
  const [email, setEmail] = useState('');

  const after = (r) => {
    if (r?.needsVerify) {
      setEmail(r.email || '');
      setStep('verify');
    } else if (r?.needsDetails) {
      setSuggested(r.name || '');
      setStep('details');
    }
  };

  return (
    <div className="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className="welcome-card">
        <img className="welcome-logo" src="/logo.png" alt="" width="72" height="72" />
        {step === 'details' ? (
          <Details suggested={suggested} onBack={() => cancelSignIn().then(() => setStep('choose'))} />
        ) : step === 'verify' ? (
          <Verify email={email} onDone={after} onBack={() => cancelSignIn().then(() => setStep('choose'))} />
        ) : (
          <>
            <h1 id="welcome-title">Welcome to Neevora</h1>
            <p className="welcome-lead">
              Every song, your way. Sign in to start listening.
            </p>
            {step === 'choose' ? <Choose onDone={after} onEmail={() => setStep('email')} /> : <EmailForm onDone={after} onBack={() => setStep('choose')} />}
            <p className="welcome-fine">
              Neevora keeps your email, name, age and the songs you play to build your profile. You can delete it any time from your profile.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function useAction(onDone) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      // Not onDone?.(await fn()): without onDone, that skips calling fn at all.
      const result = await fn();
      onDone?.(result);
    } catch (e) {
      if (!e.cancelled) setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

const ErrorLine = ({ error }) =>
  error ? (
    <p className="welcome-error" role="alert">
      {error}
    </p>
  ) : null;

const GoogleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.3-.4-3.5z" />
  </svg>
);

function Choose({ onDone, onEmail }) {
  const { busy, error, run } = useAction(onDone);
  return (
    <div className="signin-options">
      <button type="button" className="btn signin-btn signin-btn--google" disabled={busy} onClick={() => run(signInWithGoogle)}>
        {busy ? <Spinner size={18} /> : <GoogleLogo />} Continue with Google
      </button>
      <button type="button" className="btn signin-btn" disabled={busy} onClick={onEmail}>
        <Icon name="user" size={18} /> Continue with email
      </button>
      <ErrorLine error={error} />
    </div>
  );
}

function EmailForm({ onDone, onBack }) {
  const [mode, setMode] = useState('signin'); // signin | signup | reset
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, setError, run } = useAction(onDone);
  const first = useRef(null);
  useEffect(() => first.current?.focus(), []);

  const submit = (e) => {
    e.preventDefault();
    setNote('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("That email address doesn't look right.");
    if (mode === 'reset') {
      return run(async () => {
        const { resetPassword } = await import('../lib/firebase.js');
        await resetPassword(email);
        setNote(`If ${email.trim()} has a Neevora account, a link to set a new password is on its way. Check your inbox (and spam).`);
        setMode('signin');
      });
    }
    if (password.length < 6) return setError('Please type a password of at least 6 characters.');
    run(() => (mode === 'signup' ? createEmailAccount(email, password) : signInWithEmail(email, password)));
  };

  const title = mode === 'signup' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in with email';
  return (
    <form className="signin-email" onSubmit={submit} noValidate>
      <h2 className="signin-sub">{title}</h2>
      <label className="field">
        <span>Email</span>
        <input ref={first} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" inputMode="email" enterKeyHint="next" />
      </label>
      {mode !== 'reset' && (
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            enterKeyHint="go"
          />
        </label>
      )}
      <ErrorLine error={error} />
      {note && <p className="signin-note">{note}</p>}
      <button className="btn btn--accent welcome-go" disabled={busy}>
        {busy && <Spinner size={18} />} {mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}
      </button>
      <div className="signin-links">
        {mode === 'signin' && (
          <>
            <button type="button" className="link-btn" onClick={() => (setMode('signup'), setError(''))}>
              New here? Create an account
            </button>
            <button type="button" className="link-btn" onClick={() => (setMode('reset'), setError(''))}>
              Forgot password?
            </button>
          </>
        )}
        {mode !== 'signin' && (
          <button type="button" className="link-btn" onClick={() => (setMode('signin'), setError(''))}>
            I already have an account
          </button>
        )}
        <button type="button" className="link-btn" onClick={onBack}>
          ← Other ways to sign in
        </button>
      </div>
    </form>
  );
}

// An email account: confirm the address (the link Firebase emailed) before going on.
function Verify({ email, onDone, onBack }) {
  const { busy, error, run } = useAction(onDone);
  const [note, setNote] = useState('');
  const resend = () =>
    run(async () => {
      setNote('');
      await resendEmail();
      setNote('Sent again. It can take a minute; check spam too.');
    });
  return (
    <div className="signin-email">
      <h1 id="welcome-title">Check your inbox</h1>
      <p className="welcome-lead">
        We sent a link to <b>{email || 'your email'}</b>. Open it to confirm it's you, then come back here.
      </p>
      <ErrorLine error={error} />
      {note && <p className="signin-note">{note}</p>}
      <button type="button" className="btn btn--accent welcome-go" disabled={busy} onClick={() => run(confirmedEmail)}>
        {busy ? <Spinner size={18} /> : <Icon name="check" size={16} />} I've confirmed my email
      </button>
      <div className="signin-links">
        <button type="button" className="link-btn" disabled={busy} onClick={resend}>
          Send the email again
        </button>
        <button type="button" className="link-btn" onClick={onBack}>
          ← Use a different account
        </button>
      </div>
    </div>
  );
}

// A new account: name and age make the profile.
function Details({ suggested, onBack }) {
  const [name, setName] = useState(suggested.split(' ')[0] || '');
  const [age, setAge] = useState('');
  const { busy, error, setError, run } = useAction();
  const first = useRef(null);
  useEffect(() => (name ? document.getElementById('welcome-age') : first.current)?.focus(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e) => {
    e.preventDefault();
    const n = name.trim();
    const a = Number(age);
    if (!n) return setError('Please tell us your name.');
    if (!Number.isInteger(a) || a < 5 || a > 120) return setError('Please enter your age (5 to 120).');
    run(() => completeProfile(n, a));
  };

  return (
    <form onSubmit={submit} noValidate>
      <h1 id="welcome-title">Almost there</h1>
      <p className="welcome-lead">Tell us a little about you to set up your profile.</p>
      <label className="field">
        <span>Your name</span>
        <input ref={first} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rohan" maxLength={40} autoComplete="given-name" enterKeyHint="next" />
      </label>
      <label className="field">
        <span>Your age</span>
        <input id="welcome-age" value={age} onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="e.g. 21" inputMode="numeric" enterKeyHint="go" />
      </label>
      <ErrorLine error={error} />
      <button className="btn btn--accent welcome-go" disabled={busy}>
        {busy ? <Spinner size={18} /> : <Icon name="play" size={16} />} Start listening
      </button>
      <div className="signin-links">
        <button type="button" className="link-btn" onClick={onBack}>
          ← Use a different account
        </button>
      </div>
    </form>
  );
}
