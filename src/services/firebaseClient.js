// Firebase Authentication for the browser. Only public web-app identifiers are used here
// (VITE_FIREBASE_*); service-account credentials stay on the backend.
import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, getAuth, onIdTokenChanged, signInAnonymously, signInWithEmailAndPassword, signOut,
} from 'firebase/auth';
import { setAuthTokenProvider } from './backendApi';

const env = import.meta.env || {};
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const authConfigured = Boolean(config.apiKey && config.projectId);

let auth = null;
if (authConfigured) {
  auth = getAuth(initializeApp(config));
  if (env.VITE_FIREBASE_AUTH_EMULATOR_HOST) {
    connectAuthEmulator(auth, `http://${env.VITE_FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  }
  setAuthTokenProvider(async () => (auth.currentUser ? auth.currentUser.getIdToken() : null));
}

const MESSAGES = {
  'auth/invalid-credential': 'Email or password is incorrect.',
  'auth/wrong-password': 'Email or password is incorrect.',
  'auth/user-not-found': 'Email or password is incorrect.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/operation-not-allowed': 'This sign-in method is not enabled for the project.',
  'auth/admin-restricted-operation': 'Guest sign-in is not enabled for the project.',
  'auth/network-request-failed': 'Cannot reach the sign-in service. Check your connection.',
};

export function authErrorMessage(err) {
  return MESSAGES[err?.code] || 'Sign-in failed. Try again.';
}

export function signInWithEmail(email, password) {
  if (!auth) return Promise.reject(Object.assign(new Error('not configured'), { code: 'auth/not-configured' }));
  return signInWithEmailAndPassword(auth, email, password);
}

export function signInAsGuest() {
  if (!auth) return Promise.reject(Object.assign(new Error('not configured'), { code: 'auth/not-configured' }));
  return signInAnonymously(auth);
}

export function signOutUser() {
  return auth ? signOut(auth) : Promise.resolve();
}

// Calls back with the Firebase user (or null) whenever sign-in state or its token changes.
export function watchAuth(callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onIdTokenChanged(auth, callback);
}
