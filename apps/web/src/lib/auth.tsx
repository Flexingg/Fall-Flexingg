/**
 * Who is using the app. Either a Cor925 account (Sign in with Google or Apple, shared with Word and
 * Salt), which gets friends and challenges, or no account at all, which keeps everything on this
 * device (Today, Trends, the day screen).
 */
import type { MeUser } from '@gauntlet/shared';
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
import type { User } from 'firebase/auth';
import { get, onSignedOut } from './api';
import { applyAccountSettings } from './display';
import { applyAccountTheme } from './theme';
import { stopNativePushOnSignOut } from './push';
import { clearStored } from './session';
import { storage } from './storage';
import { ctx, type Account } from './local/ctx';
import { pullPrefs } from './local/prefs';

type Status = 'loading' | 'signedOut' | 'signedIn';
/** cloud: signed in to a Cor925 account. local: using the app without an account. */
export type Mode = 'cloud' | 'local';

const ACCOUNT_KEY = 'gauntlet.account.v1';

interface AuthValue {
  status: Status;
  user: MeUser | null;
  mode: Mode | null;
  /** Why the last sign-in failed, to show on the sign-in screen. */
  notice: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  /** Use the app on this device without an account. */
  continueWithoutAccount: (displayName?: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: MeUser) => void;
}

const AuthContext = createContext<AuthValue | null>(null);

async function loadAccount(): Promise<Account | null> {
  try {
    const raw = await storage.get(ACCOUNT_KEY);
    return raw ? (JSON.parse(raw) as Account) : null;
  } catch {
    return null;
  }
}

async function saveAccount(a: Account | null) {
  await storage.set(ACCOUNT_KEY, a ? JSON.stringify(a) : null);
}

async function adopt(a: Account) {
  ctx.account = a;
  if (a.cloud) {
    const { getCor925Firebase } = await import('./cor925/firebase');
    ctx.db = getCor925Firebase().db;
  } else ctx.db = null;
}

const accountOf = (u: User): Account => ({
  uid: u.uid,
  email: u.email ?? '',
  displayName: u.displayName ?? 'You',
  photoURL: u.photoURL ?? '',
  cloud: true,
});

/** After a cloud sign-in: the shared friend profile, and this account's saved settings. */
async function afterCloudSignIn(a: Account) {
  await pullPrefs();
  try {
    const { ensureFriendProfile } = await import('./cor925/friends');
    await ensureFriendProfile(ctx.db!, a.uid, a.displayName, a.photoURL);
  } catch {
    /* offline: tried again next start */
  }
}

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

  const signedIn = useCallback(async (a: Account) => {
    await adopt(a);
    setUser(await get<MeUser>('/api/me'));
    setMode(a.cloud ? 'cloud' : 'local');
    setStatus('signedIn');
    setNotice(null);
  }, []);

  const signOutLocally = useCallback(async () => {
    ctx.account = null;
    ctx.db = null;
    await saveAccount(null);
    await clearStored();
    qc.clear();
    setUser(null);
    setMode(null);
    setStatus('signedOut');
  }, [qc]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await loadAccount();
      if (cancelled) return;
      if (!saved) return setStatus('signedOut');
      // Opens straight away from the saved account (offline too); Firebase confirms it below.
      await signedIn(saved);
      if (saved.cloud) {
        void afterCloudSignIn(saved);
        const { getCor925Firebase } = await import('./cor925/firebase');
        const { onAuthStateChanged } = await import('firebase/auth');
        const { auth } = getCor925Firebase();
        const off = onAuthStateChanged(auth, (u) => {
          off();
          // Firebase has no session for this account any more (revoked, deleted elsewhere).
          if (!cancelled && !u) {
            setNotice('You were signed out. Sign in again to see your challenges.');
            void signOutLocally();
          }
        });
      }
    })();
    const off = onSignedOut(() => void signOutLocally());
    return () => {
      cancelled = true;
      off();
    };
  }, [signedIn, signOutLocally]);

  const cloudSignIn = useCallback(
    async (how: 'google' | 'apple') => {
      const fb = await import('./cor925/firebase');
      try {
        const u =
          how === 'google' ? await fb.signInWithGoogleCor925() : await fb.signInWithAppleCor925();
        const a = accountOf(u);
        await saveAccount(a);
        qc.clear();
        await adopt(a);
        await afterCloudSignIn(a);
        await signedIn(a);
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Sign-in did not finish.');
        throw err;
      }
    },
    [qc, signedIn],
  );

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      mode,
      notice,
      signInWithGoogle: () => cloudSignIn('google'),
      signInWithApple: () => cloudSignIn('apple'),
      continueWithoutAccount: async (displayName = 'You') => {
        const a: Account = { uid: 'local', email: '', displayName, photoURL: '', cloud: false };
        await saveAccount(a);
        qc.clear();
        await signedIn(a);
      },
      logout: async () => {
        await stopNativePushOnSignOut();
        if (ctx.account?.cloud) {
          const { signOutCor925 } = await import('./cor925/firebase');
          await signOutCor925().catch(() => undefined);
        }
        await signOutLocally();
      },
      setUser,
    }),
    [status, user, mode, notice, cloudSignIn, qc, signedIn, signOutLocally],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
