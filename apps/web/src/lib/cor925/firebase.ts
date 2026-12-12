/**
 * Lazy Firebase App / Auth / Firestore initialization for the Cor925 store build.
 * Never initialized in the self-hosted SparkyFitness flavor.
 */
import { registerPlugin } from '@capacitor/core';
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  OAuthProvider,
  connectAuthEmulator,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithCredential,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  initializeFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { isNative, platform } from '../platform';
import {
  COR925_APP_KEY,
  COR925_FIREBASE_CONFIG,
  COR925_IOS_CLIENT_ID,
  COR925_USE_EMULATORS,
  COR925_WEB_CLIENT_ID,
} from './config';

interface GoogleAuthNative {
  /** Android uses `webClientId`; iPhone signs in with its own `iosClientId`. */
  signIn(opts: { webClientId: string; iosClientId?: string }): Promise<{ idToken: string }>;
}
const GoogleAuth = registerPlugin<GoogleAuthNative>('GoogleAuth');

/** iPhone: Sign in with Apple through the system sheet (packages/ios-native). */
interface AppleAuthNative {
  signIn(): Promise<{ idToken: string; rawNonce: string; givenName?: string; familyName?: string }>;
}
const AppleAuth = registerPlugin<AppleAuthNative>('AppleAuth');

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function getCor925Firebase(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  if (!appInstance) {
    appInstance = getApps()[0] ?? initializeApp(COR925_FIREBASE_CONFIG);
    // In the iPhone app's web view getAuth() can hang loading its popup helper, which native
    // sign-in never uses; keep the session in IndexedDB as on the web.
    authInstance =
      isNative && platform === 'ios'
        ? initializeAuth(appInstance, { persistence: indexedDBLocalPersistence })
        : getAuth(appInstance);
    dbInstance = isNative
      ? initializeFirestore(appInstance, { experimentalForceLongPolling: true })
      : getFirestore(appInstance);
    if (COR925_USE_EMULATORS) {
      connectAuthEmulator(authInstance, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(dbInstance, '127.0.0.1', 8180);
    }
  }
  return { app: appInstance, auth: authInstance!, db: dbInstance! };
}

/**
 * Ensure `users/{uid}` exists and carries `apps.gauntlet: true` without clobbering Word/Salt flags.
 */
export async function touchCor925UserProfile(db: Firestore, user: User): Promise<void> {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      displayName: user.displayName ?? '',
      email: user.email ?? '',
      photoURL: user.photoURL ?? '',
      createdAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
      apps: { [COR925_APP_KEY]: true },
    });
    return;
  }
  const existingApps = (snap.data().apps as Record<string, boolean> | undefined) ?? {};
  await updateDoc(ref, {
    displayName: user.displayName ?? snap.data().displayName ?? '',
    email: user.email ?? snap.data().email ?? '',
    photoURL: user.photoURL ?? snap.data().photoURL ?? '',
    lastSeenAt: serverTimestamp(),
    apps: { ...existingApps, [COR925_APP_KEY]: true },
  });
}

/**
 * End-to-end tests against the Firebase emulators (e2e/cloud): the Auth emulator accepts an
 * unsigned Google token, so a test names who signs in (`gauntlet.e2e.user` in localStorage).
 * Only in emulator builds; production never reads it.
 */
function emulatorTestUser(): { sub: string; name: string; email: string } | null {
  if (!COR925_USE_EMULATORS || typeof localStorage === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem('gauntlet.e2e.user') ?? 'null');
  } catch {
    return null;
  }
}

export async function signInWithGoogleCor925(): Promise<User> {
  const { auth, db } = getCor925Firebase();
  let user: User;
  const testUser = emulatorTestUser();
  if (testUser) {
    const token = JSON.stringify({ ...testUser, email_verified: true });
    user = (await signInWithCredential(auth, GoogleAuthProvider.credential(token))).user;
  } else if (isNative && (platform === 'android' || platform === 'ios')) {
    const { idToken } = await GoogleAuth.signIn({
      webClientId: COR925_WEB_CLIENT_ID,
      iosClientId: COR925_IOS_CLIENT_ID,
    });
    const cred = GoogleAuthProvider.credential(idToken);
    const res = await signInWithCredential(auth, cred);
    user = res.user;
  } else {
    const provider = new GoogleAuthProvider();
    const res = await signInWithPopup(auth, provider);
    user = res.user;
  }
  await touchCor925UserProfile(db, user);
  return user;
}

/** Sign in with Apple (required alongside Google Sign-In on iOS App Store). */
export async function signInWithAppleCor925(): Promise<User> {
  const { auth, db } = getCor925Firebase();
  const provider = new OAuthProvider('apple.com');
  if (isNative && platform === 'ios') {
    const a = await AppleAuth.signIn();
    const res = await signInWithCredential(
      auth,
      provider.credential({ idToken: a.idToken, rawNonce: a.rawNonce }),
    );
    // Apple only shares the name the first time; Firebase doesn't keep it from the token.
    const name = [a.givenName, a.familyName].filter(Boolean).join(' ');
    if (name && !res.user.displayName) await updateProfile(res.user, { displayName: name });
    await touchCor925UserProfile(db, res.user);
    return res.user;
  }
  provider.addScope('email');
  provider.addScope('name');
  const res = await signInWithPopup(auth, provider);
  await touchCor925UserProfile(db, res.user);
  return res.user;
}

export async function signOutCor925(): Promise<void> {
  const { auth } = getCor925Firebase();
  await signOut(auth);
}
