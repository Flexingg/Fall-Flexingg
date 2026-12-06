import type { LoginRequest, LoginResponse, MeUser, SignupRequest } from '@gauntlet/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  ApiError,
  get,
  getApiBase,
  login as apiLogin,
  logout as apiLogout,
  onSignedOut,
  refreshOutcome,
  setApiBase,
} from './api';
import { DirectError } from './direct/DirectBackend';
import { secret } from './direct/secret';
import { stopNativePushOnSignOut } from './push';
import { DEFAULT_SERVER_URL, DIRECT_AVAILABLE, IS_STORE_BUILD, isNative, timezone } from './platform';
import {
  cleanUrl,
  clearStored,
  loadStored,
  makeDirect,
  saveStored,
  session,
  type Mode,
} from './session';
import { applyAccountSettings } from './display';
import { applyAccountTheme } from './theme';
import { storage } from './storage';
import { Cor925Backend } from './cor925/Cor925Backend';
import { getCor925Firebase, signInWithGoogleCor925, signOutCor925 } from './cor925/firebase';
import {
  buildLocalMeUser,
  cor925State,
  loadCor925Profile,
  saveCor925Profile,
  syncLocalHealthConnect,
  type StoredCor925Profile,
} from './cor925/storeSession';

type Status = 'loading' | 'signedOut' | 'signedIn';

export interface DirectLogin {
  sparkyUrl: string;
  apiKey: string;
  /** Optional Gauntlet server. Left empty, the app talks to SparkyFitness only. */
  serverUrl?: string;
}

interface AuthValue {
  status: Status;
  user: MeUser | null;
  /** How the app is talking right now. Null while signed out. */
  mode: Mode | null;
  /** Why the last automatic sign-in failed (for example the key was revoked). */
  notice: string | null;
  login: (req: LoginRequest) => Promise<LoginResponse>;
  verify: (ticket: string, code: string) => Promise<LoginResponse>;
  /** Create a SparkyFitness account through the Gauntlet server and sign in. */
  signup: (req: SignupRequest) => Promise<LoginResponse>;
  /** Sign in as the built-in demo account (sample data, no SparkyFitness needed). */
  loginDemo: () => Promise<LoginResponse>;
  loginDirect: (input: DirectLogin) => Promise<void>;
  /** Cor925 store build: sign in with Google (Firebase Auth). */
  loginCor925Google: () => Promise<void>;
  /** Cor925 store build: continue locally on this device with no account. */
  loginCor925Local: (displayName?: string) => Promise<void>;
  /** Direct mode only: sign in at a Gauntlet server with the key already on the phone. */
  connectServer: (serverUrl: string) => Promise<void>;
  /** Back to direct mode; the key stays on the phone. */
  disconnectServer: () => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: MeUser) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<MeUser | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const qc = useQueryClient();

  // Units, clock and number format follow the account as soon as it is known.
  useLayoutEffect(() => {
    applyAccountSettings(user?.settings);
    applyAccountTheme(user?.settings);
  }, [user?.settings]);

  useEffect(() => {
    let cancelled = false;
    const done = (s: Status, u: MeUser | null = null, m: Mode | null = null) => {
      if (cancelled) return;
      setUser(u);
      setMode(m);
      setStatus(s);
    };

    (async () => {
      if (IS_STORE_BUILD) {
        const profile = await loadCor925Profile();
        if (!profile) return done('signedOut');
        cor925State.profile = profile;
        if (profile.cloud) {
          const { db } = getCor925Firebase();
          cor925State.db = db;
          cor925State.backend = new Cor925Backend(
            db,
            {
              uid: profile.uid,
              displayName: profile.displayName,
              photoURL: profile.photoURL,
              timezone,
            },
            storage,
          );
        }
        return done('signedIn', buildLocalMeUser(profile), 'cor925');
      }

      const stored = DIRECT_AVAILABLE ? await loadStored() : null;
      // Installs from before direct mode have a refresh token but no saved mode.
      const legacyServer = isNative && !stored?.mode && !!(await storage.get('gauntlet.refresh'));

      if (stored?.mode === 'direct' && stored.sparkyUrl) {
        const key = await secret.get();
        if (!key) return done('signedOut');
        const backend = makeDirect(stored.sparkyUrl, key);
        try {
          const me = await backend.me();
          session.direct = backend;
          return done('signedIn', me, 'direct');
        } catch (err) {
          if (err instanceof DirectError && err.code === 'sparky_key_invalid') {
            await clearStored();
            if (!cancelled) setNotice(err.message);
          } else if (!cancelled) {
            setNotice(err instanceof Error ? err.message : null);
          }
          return done('signedOut');
        }
      }

      if (stored?.mode === 'server' || legacyServer) {
        setApiBase(stored?.serverUrl || DEFAULT_SERVER_URL);
        if (!stored?.mode) await saveStored({ mode: 'server', serverUrl: getApiBase() });
      }

      // Only a refusal signs anyone out. No network yet (just woke from sleep) opens the app
      // signed in without the profile; the effect below fetches it as soon as the network is back.
      const outcome = await refreshOutcome();
      if (outcome === 'denied') return done('signedOut');
      if (outcome !== 'ok') return done('signedIn', null, 'server');
      try {
        done('signedIn', await get<MeUser>('/api/me'), 'server');
      } catch (err) {
        if (err instanceof ApiError && err.status === 0) done('signedIn', null, 'server');
        else done('signedOut');
      }
    })();

    const off = onSignedOut(() => {
      if (IS_STORE_BUILD) return;
      setUser(null);
      setMode(null);
      setStatus('signedOut');
      qc.clear();
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [qc]);

  // Opened without the profile (offline at launch): keep asking until it arrives.
  useEffect(() => {
    if (status !== 'signedIn' || user || mode !== 'server') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 2000;
    const attempt = async () => {
      clearTimeout(timer);
      try {
        const me = await get<MeUser>('/api/me');
        if (!cancelled) setUser(me);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status !== 0 && err.status < 500) return;
        timer = setTimeout(attempt, delay);
        delay = Math.min(delay * 2, 30_000);
      }
    };
    void attempt();
    const again = () => {
      delay = 2000;
      void attempt();
    };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [status, user, mode]);

  const finish = useCallback((res: LoginResponse) => {
    if (res.status === 'ok') {
      setUser(res.user);
      setMode('server');
      setStatus('signedIn');
      setNotice(null);
    }
    return res;
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      mode,
      notice,
      login: async (req) => {
        const res = await apiLogin('/api/auth/login', req);
        if (res.status === 'ok' && DIRECT_AVAILABLE)
          await saveStored({ mode: 'server', serverUrl: getApiBase() });
        return finish(res);
      },
      loginDemo: async () => finish(await apiLogin('/api/auth/demo', {})),
      signup: async (req) => {
        const res = await apiLogin('/api/auth/signup', req);
        if (res.status === 'ok' && DIRECT_AVAILABLE)
          await saveStored({ mode: 'server', serverUrl: getApiBase() });
        return finish(res);
      },
      verify: async (ticket, code) => {
        const res = await apiLogin('/api/auth/login/2fa', { ticket, code });
        if (res.status === 'ok' && DIRECT_AVAILABLE)
          await saveStored({ mode: 'server', serverUrl: getApiBase() });
        return finish(res);
      },

      loginDirect: async ({ sparkyUrl, apiKey, serverUrl }) => {
        const url = cleanUrl(sparkyUrl);
        const key = apiKey.trim();
        const backend = makeDirect(url, key);
        await backend.check(); // throws DirectError with a specific reason
        qc.clear();
        if (serverUrl?.trim()) {
          // Full app: the Gauntlet server signs in with the same key.
          const server = cleanUrl(serverUrl);
          const before = getApiBase();
          setApiBase(server);
          let res: LoginResponse;
          try {
            res = await apiLogin('/api/auth/login', { method: 'api_key', apiKey: key });
          } catch (err) {
            setApiBase(before);
            throw err;
          }
          await secret.set(key);
          await saveStored({ mode: 'server', sparkyUrl: url, serverUrl: server });
          finish(res);
          return;
        }
        await secret.set(key);
        await saveStored({ mode: 'direct', sparkyUrl: url, serverUrl: null });
        session.direct = backend;
        setUser(await backend.me());
        setMode('direct');
        setStatus('signedIn');
        setNotice(null);
      },

      connectServer: async (serverUrl) => {
        const key = await secret.get();
        if (!key) throw new Error('The SparkyFitness key is missing. Sign out and sign in again.');
        const server = cleanUrl(serverUrl);
        const before = getApiBase();
        setApiBase(server);
        let res: LoginResponse;
        try {
          res = await apiLogin('/api/auth/login', { method: 'api_key', apiKey: key });
        } catch (err) {
          setApiBase(before);
          throw err;
        }
        qc.clear();
        session.direct = null;
        await saveStored({ mode: 'server', serverUrl: server });
        finish(res);
      },

      disconnectServer: async () => {
        const stored = await loadStored();
        const key = await secret.get();
        if (!stored.sparkyUrl || !key)
          throw new Error('No SparkyFitness key on this phone. Sign out and sign in again.');
        await apiLogout();
        const backend = makeDirect(stored.sparkyUrl, key);
        qc.clear();
        session.direct = backend;
        await saveStored({ mode: 'direct', serverUrl: null });
        setUser(await backend.me());
        setMode('direct');
      },

      loginCor925Google: async () => {
        const fbUser = await signInWithGoogleCor925();
        const { db } = getCor925Firebase();
        const profile: StoredCor925Profile = {
          uid: fbUser.uid,
          email: fbUser.email ?? '',
          displayName: fbUser.displayName ?? 'You',
          photoURL: fbUser.photoURL ?? '',
          cloud: true,
        };
        await saveCor925Profile(profile);
        await saveStored({ mode: 'cor925', sparkyUrl: null, serverUrl: null });
        cor925State.db = db;
        cor925State.backend = new Cor925Backend(
          db,
          {
            uid: profile.uid,
            displayName: profile.displayName,
            photoURL: profile.photoURL,
            timezone,
          },
          storage,
        );
        qc.clear();
        setUser(buildLocalMeUser(profile));
        setMode('cor925');
        setStatus('signedIn');
        setNotice(null);
        // Best-effort initial sync of Health Connect & Salt in background.
        void syncLocalHealthConnect(14).catch(() => {});
        void cor925State.backend.syncSalt(30).catch(() => {});
      },

      loginCor925Local: async (displayName = 'You') => {
        const profile: StoredCor925Profile = {
          uid: 'local',
          email: '',
          displayName,
          photoURL: '',
          cloud: false,
        };
        await saveCor925Profile(profile);
        await saveStored({ mode: 'cor925', sparkyUrl: null, serverUrl: null });
        cor925State.db = null;
        cor925State.backend = null;
        qc.clear();
        setUser(buildLocalMeUser(profile));
        setMode('cor925');
        setStatus('signedIn');
        setNotice(null);
        void syncLocalHealthConnect(14).catch(() => {});
      },

      logout: async () => {
        await stopNativePushOnSignOut();
        if (mode === 'cor925') {
          if (cor925State.profile?.cloud) await signOutCor925().catch(() => {});
          cor925State.backend = null;
          cor925State.db = null;
          await saveCor925Profile(null);
        }
        if (mode === 'server') await apiLogout();
        if (DIRECT_AVAILABLE) await clearStored();
        qc.clear();
        setUser(null);
        setMode(null);
        setStatus('signedOut');
      },
      setUser,
    }),
    [status, user, mode, notice, finish, qc],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
