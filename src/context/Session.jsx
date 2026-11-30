import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { fetchSession } from '../services/backendApi';
import { authConfigured, signOutUser, watchAuth } from '../services/firebaseClient';

// Sign-in state (Firebase) joined with what the backend grants (role, permissions). The backend is the
// authority: buttons are enabled from /api/session, and every write is checked again server-side.
const SessionContext = createContext(null);
const PREVIEW_KEY = 'surprice.readOnlyPreview';

function readPreview() {
  try { return sessionStorage.getItem(PREVIEW_KEY) === '1'; } catch { return false; }
}

export function SessionProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(undefined); // undefined while Firebase restores the session
  const [preview, setPreview] = useState(readPreview);
  const [grant, setGrant] = useState({ status: 'idle', session: null, error: '' });

  useEffect(() => watchAuth((user) => setFirebaseUser(user || null)), []);

  const signedIn = Boolean(firebaseUser) || preview;
  const uid = firebaseUser?.uid;

  useEffect(() => {
    if (firebaseUser === undefined || !signedIn) return undefined;
    const controller = new AbortController();
    fetchSession({ signal: controller.signal })
      .then((session) => setGrant({ status: 'ready', session, error: '' }))
      .catch((err) => { if (err.name !== 'AbortError') setGrant({ status: 'error', session: null, error: err.message }); });
    return () => controller.abort();
  }, [firebaseUser, uid, signedIn]);

  const startPreview = useCallback(() => {
    try { sessionStorage.setItem(PREVIEW_KEY, '1'); } catch { /* storage unavailable */ }
    setPreview(true);
  }, []);

  const signOut = useCallback(async () => {
    try { sessionStorage.removeItem(PREVIEW_KEY); } catch { /* storage unavailable */ }
    setPreview(false);
    setGrant({ status: 'idle', session: null, error: '' });
    await signOutUser();
  }, []);

  const value = useMemo(() => {
    const session = grant.session;
    const anonymous = firebaseUser?.isAnonymous;
    const label = firebaseUser?.email || (anonymous ? 'Guest' : preview ? 'Read-only preview' : '');
    return {
      ready: firebaseUser !== undefined,
      signedIn,
      authConfigured,
      firebaseUser,
      isGuest: !firebaseUser?.email,
      label,
      role: session?.role || 'viewer',
      permissions: session?.permissions || [],
      sessionStatus: grant.status,
      sessionError: grant.error,
      can: (permission) => Boolean(session?.permissions?.includes(permission)),
      startPreview,
      signOut,
    };
  }, [firebaseUser, preview, signedIn, grant, startPreview, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession() {
  return useContext(SessionContext) || {
    ready: true, signedIn: false, authConfigured: false, isGuest: true, label: '', role: 'viewer', permissions: [],
    sessionStatus: 'idle', sessionError: '', can: () => false, startPreview: () => {}, signOut: async () => {},
  };
}
