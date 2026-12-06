/**
 * Lazy Firebase App / Auth / Firestore initialization for the Cor925 store build.
 * Never initialized in the self-hosted SparkyFitness flavor.
 */
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  OAuthProvider,
  connectAuthEmulator,
  getAuth,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { COR925_APP_KEY, COR925_FIREBASE_CONFIG, COR925_USE_EMULATORS } from './config';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function getCor925Firebase(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  if (!appInstance) {
    appInstance = getApps()[0] ?? initializeApp(COR925_FIREBASE_CONFIG);
    authInstance = getAuth(appInstance);
    dbInstance = getFirestore(appInstance);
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

export async function signInWithGoogleCor925(): Promise<User> {
  const { auth, db } = getCor925Firebase();
  const provider = new GoogleAuthProvider();
  const res = await signInWithPopup(auth, provider);
  await touchCor925UserProfile(db, res.user);
  return res.user;
}

/** Sign in with Apple (required alongside Google Sign-In on iOS App Store). */
export async function signInWithAppleCor925(): Promise<User> {
  const { auth, db } = getCor925Firebase();
  const provider = new OAuthProvider('apple.com');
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
