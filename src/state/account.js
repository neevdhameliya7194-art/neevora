// Signing in (Google or email) and tying the account to a Neevora profile.
// The cloud keeps which profile belongs to which account, so signing in on a
// new phone or browser brings back the same name, age and profile ID.
import { CLOUD } from '../lib/community.js';
import { viewersApi } from '../lib/api.js';
import { emailSignIn, emailSignUp, firebaseSignOut, googleSignIn, idToken, needsEmailConfirm, recheckEmail, resendConfirmation } from '../lib/firebase.js';
import { profile } from './profile.js';

async function cloud(body) {
  if (!CLOUD) throw new Error('Signing in needs the Neevora cloud');
  let res;
  try {
    res = await fetch(CLOUD + '/account', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error("You're offline, or the connection is weak. Please try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Signing in failed. Please try again.'), { status: res.status });
  return data;
}

// owner: one of Neevora's owner accounts (can add YouTube channels to Community).
const accountOf = (user, r) => ({
  uid: user.uid,
  email: r.email || user.email || '',
  provider: user.providerData?.[0]?.providerId || '',
  photo: user.photoURL || null,
  owner: Boolean(r.owner),
});

// The signed-in Firebase user, waiting for name and age (a brand-new account).
let pending = null;

// After Firebase sign-in: load the account's profile, or ask a new account
// for its name and age. (Profiles from before sign-in were cleared in v1.4.0.)
async function finish(user, force = false) {
  // An email account works once its address is confirmed (the emailed link).
  if (needsEmailConfirm(user)) {
    pending = user;
    return { needsVerify: true, email: user.email || '' };
  }
  const r = await cloud({ idToken: await idToken(user, force) });
  if (!r.viewer) {
    pending = user;
    return { needsDetails: true, name: r.name || user.displayName || '' };
  }
  await use(r.viewer, accountOf(user, r));
  return { needsDetails: false };
}

// Make sure this device's profile store has the account's profile, then show it.
async function use(v, account) {
  try {
    await viewersApi.create(v.name, v.age, { id: v.id, joined: v.joined });
  } catch {
    /* the profile still works; plays are kept and sent later */
  }
  pending = null;
  profile.set({ id: v.id, name: v.name, age: v.age, joined: v.joined, account });
}

export const signInWithGoogle = async () => finish(await googleSignIn());
export const signInWithEmail = async (email, password) => finish(await emailSignIn(email, password));
export const createEmailAccount = async (email, password) => finish(await emailSignUp(email, password));

// A new account: its name and age make a new profile, tied to the account.
export async function completeProfile(name, age) {
  if (!pending) throw new Error('Please sign in again');
  const user = pending;
  const v = await viewersApi.create(name, age);
  const r = await cloud({ idToken: await idToken(user), viewer: { id: v.id, name: v.name, age: v.age, joined: v.joined } });
  await use(r.viewer || v, accountOf(user, r));
}

// "I've confirmed my email": check with Firebase, then carry on signing in.
export async function confirmedEmail() {
  if (!pending) throw new Error('Please sign in again');
  if (!(await recheckEmail(pending))) throw new Error("Not confirmed yet. Open the link in the email we sent you (check spam too), then tap again.");
  return finish(pending, true);
}

export async function resendEmail() {
  if (!pending) throw new Error('Please sign in again');
  await resendConfirmation(pending);
}

export async function cancelSignIn() {
  pending = null;
  await firebaseSignOut().catch(() => {});
}

// On opening Neevora: refresh what the cloud says about this account (e.g. the
// owner flag), quietly; nothing changes if offline or signed out.
export async function refreshAccount() {
  const p = profile.get();
  if (!p.id || !p.account) return;
  try {
    const token = await idToken();
    if (!token) return;
    const r = await cloud({ idToken: token });
    if (r.viewer?.id === p.id) profile.set({ account: { ...profile.get().account, owner: Boolean(r.owner), email: r.email || p.account.email } });
  } catch {
    /* offline: keep what we have */
  }
}

export async function signOut() {
  await firebaseSignOut().catch(() => {});
  profile.set({ id: null, name: null, age: null, joined: null, account: null });
}
