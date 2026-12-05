// Sign-in with Google or email + password, through Firebase Authentication
// (free plan). This config is a public identifier for the Firebase project,
// not a secret: Google expects it to ship inside apps and websites.
// Loaded only when someone signs in, so the rest of Neevora stays light.
import { IS_ANDROID } from './server.js';

const CONFIG = {
  apiKey: 'AIzaSyAPKk-e_Y56wKmRCGtFALiIu3pr4rnH0XY',
  authDomain: 'neevora-80586.firebaseapp.com',
  projectId: 'neevora-80586',
  storageBucket: 'neevora-80586.firebasestorage.app',
  messagingSenderId: '337635186084',
  appId: '1:337635186084:web:566834024c98b116139d31',
};
// Google's "Web client" for this project (Authentication → Google → Web SDK
// configuration). The Android account picker needs it to make a token Firebase accepts.
const WEB_CLIENT_ID = '337635186084-4v112a53j3kv783tq7bg4dl191ddvcuu.apps.googleusercontent.com';

let ready = null;
function load() {
  ready ||= Promise.all([import('firebase/app'), import('firebase/auth')]).then(([app, auth]) => {
    const fb = app.initializeApp(CONFIG);
    const a = auth.getAuth(fb);
    a.useDeviceLanguage();
    return { a, auth };
  });
  return ready;
}

// Firebase's error codes, in plain words.
const WORDS = {
  'auth/invalid-email': "That email address doesn't look right.",
  'auth/missing-email': 'Please type your email address.',
  'auth/missing-password': 'Please type your password.',
  'auth/weak-password': 'Please choose a password of at least 6 characters.',
  'auth/email-already-in-use': 'There is already an account with this email. Sign in instead.',
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with this email yet. Create one instead.',
  'auth/user-disabled': 'This account has been turned off.',
  'auth/too-many-requests': 'Too many tries. Please wait a few minutes and try again.',
  'auth/network-request-failed': "You're offline, or the connection is weak. Please try again.",
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
  'auth/popup-closed-by-user': null, // they closed it themselves
  'auth/cancelled-popup-request': null,
  'auth/account-exists-with-different-credential': 'This email already signs in another way. Use that, then you can use both.',
  'auth/operation-not-allowed': 'This way of signing in is turned off right now.',
  'auth/unauthorized-domain': "Sign-in isn't set up for this web address yet.",
};
function friendly(e) {
  if (e?.code && e.code in WORDS) {
    const msg = WORDS[e.code];
    return Object.assign(new Error(msg || 'Cancelled'), { cancelled: msg === null });
  }
  return e instanceof Error ? e : new Error(String(e));
}
const wrap = (fn) =>
  async (...args) => {
    try {
      return await fn(...args);
    } catch (e) {
      throw friendly(e);
    }
  };

export const googleSignIn = wrap(async () => {
  const { a, auth } = await load();
  if (IS_ANDROID) {
    // Google doesn't allow its sign-in page inside apps' web views: Android's
    // own account picker gives us a Google ID token instead.
    const { GoogleSignIn } = await import('./native.js');
    let token;
    try {
      ({ idToken: token } = await GoogleSignIn.signIn({ webClientId: WEB_CLIENT_ID }));
    } catch (e) {
      if (/cancel/i.test(e?.message || '')) throw Object.assign(new Error('Cancelled'), { cancelled: true });
      throw new Error(e?.message || "Couldn't sign in with Google");
    }
    return (await auth.signInWithCredential(a, auth.GoogleAuthProvider.credential(token))).user;
  }
  const provider = new auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return (await auth.signInWithPopup(a, provider)).user;
});

export const emailSignIn = wrap(async (email, password) => {
  const { a, auth } = await load();
  return (await auth.signInWithEmailAndPassword(a, email.trim(), password)).user;
});

export const emailSignUp = wrap(async (email, password) => {
  const { a, auth } = await load();
  const user = (await auth.createUserWithEmailAndPassword(a, email.trim(), password)).user;
  auth.sendEmailVerification(user).catch(() => {});
  return user;
});

export const resetPassword = wrap(async (email) => {
  const { a, auth } = await load();
  await auth.sendPasswordResetEmail(a, email.trim());
});

export const firebaseSignOut = async () => {
  const { a, auth } = await load();
  await auth.signOut(a);
  if (IS_ANDROID) (await import('./native.js')).GoogleSignIn.signOut().catch(() => {});
};

// A fresh ID token for the signed-in account (null if nobody is signed in).
// force: a brand-new token (e.g. just after the email was confirmed).
export async function idToken(user, force = false) {
  const { a } = await load();
  // Just after the app opens, the saved sign-in may still be loading.
  if (!user) await a.authStateReady?.();
  const u = user || a.currentUser;
  return u ? u.getIdToken(force) : null;
}

// Email accounts: has the emailed confirmation link been opened yet?
export const needsEmailConfirm = (user) => user?.providerData?.[0]?.providerId === 'password' && !user.emailVerified;
export const recheckEmail = wrap(async (user) => {
  await user.reload();
  return user.emailVerified;
});
export const resendConfirmation = wrap(async (user) => {
  const { auth } = await load();
  await auth.sendEmailVerification(user);
});
