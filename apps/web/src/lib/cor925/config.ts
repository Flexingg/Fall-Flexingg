/**
 * Cor925 shared Firebase project configuration (cor-1-9-25).
 * Public client identifiers only; access is enforced by `Flexingg/cor925/firestore.rules`.
 */
import { isNative } from '../platform';

export const COR925_APP_KEY = 'gauntlet' as const;
/** Registered Android app ID in Firebase project `cor-1-9-25` for `com.cor925.gauntlet`. */
export const COR925_ANDROID_APP_ID = '1:83345790157:android:484c1452102eebf0208584' as const;
/** Shared OAuth Web Client ID for `cor-1-9-25` (used by Android Credential Manager). */
export const COR925_WEB_CLIENT_ID =
  '83345790157-6ogmjulner6bk7g85mu2q0h96h69fg4f.apps.googleusercontent.com' as const;

/** OAuth client for the iPhone app (Firebase iOS app `1:83345790157:ios:bb791cfbeae2c594208584`). */
export const COR925_IOS_CLIENT_ID =
  '83345790157-tk3eg12ddrm2950riogjvrsmhdrh2of7.apps.googleusercontent.com' as const;

export const COR925_URLS = {
  home: 'https://cor925.com',
  privacy: 'https://cor925.com/privacy',
  deleteAccount: 'https://cor925.com/delete-account',
  invite: (code: string) => `https://gauntlet.cor925.com/j/${code}`,
  playStore: 'https://play.google.com/store/apps/details?id=com.cor925.gauntlet',
} as const;

/**
 * Only talk to local Firebase emulators when explicitly requested (`VITE_COR925_EMULATORS=1`)
 * or during desktop browser dev. Never on native Capacitor (where WebView serves from `https://localhost`).
 */
export const COR925_USE_EMULATORS =
  import.meta.env.VITE_COR925_EMULATORS === '1' ||
  (!isNative &&
    import.meta.env.DEV &&
    typeof location !== 'undefined' &&
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1') &&
    import.meta.env.VITE_COR925_PROD !== '1');

export const COR925_FIREBASE_CONFIG = COR925_USE_EMULATORS
  ? {
      apiKey: 'demo-key',
      authDomain: 'demo-cor925.firebaseapp.com',
      projectId: 'demo-cor925',
      appId: 'demo-app',
    }
  : {
      apiKey: 'AIzaSyAZqVUcxHsqI192R7_23dKylAbgLL7XG-s',
      authDomain: 'cor925.com',
      projectId: 'cor-1-9-25',
      appId: '1:83345790157:web:afccaa383275198c208584',
    };

/** Unambiguous 8-char alphabet matching Word's friend codes (no 0/O/1/I/L). */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function randomCode(len = 8): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[(bytes[i] ?? 0) % CODE_ALPHABET.length];
  }
  return out;
}
