/**
 * Turning notifications on for this device. In the Android app, the background job
 * (lib/background.ts) shows what the Cloud Functions put in the inbox: no Google services needed.
 * Browsers have no push yet; the bell in the app shows everything.
 */
import { api, post } from './api';
import {
  GauntletBackground,
  hasBackgroundJob,
  setBackgroundPref,
  stopBackground,
} from './background';
import { isNative } from './platform';

// ---------- Android app ----------

export const hasNativePush = hasBackgroundJob;

export async function nativePushStatus(): Promise<{ enabled: boolean; blocked: boolean }> {
  const s = await GauntletBackground.status();
  return {
    enabled: s.configured && s.notifications && s.notificationPermission === 'granted',
    blocked: s.notificationPermission === 'denied',
  };
}

/** Returns false when the person said no to Android's permission prompt. */
export async function enableNativePush(): Promise<boolean> {
  const { granted } = await GauntletBackground.requestNotifications();
  if (!granted) return false;
  await setBackgroundPref('phoneNotifications', true);
  return true;
}

export async function disableNativePush(): Promise<void> {
  await setBackgroundPref('phoneNotifications', false);
}

/** Sign-out: the background job forgets this account (best effort, never blocks signing out). */
export async function stopNativePushOnSignOut(): Promise<void> {
  await stopBackground();
}

// ---------- Browsers ----------

export const webPushSupported =
  !isNative &&
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  typeof window !== 'undefined' &&
  'PushManager' in window &&
  'Notification' in window;

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  return navigator.serviceWorker.ready;
}

export async function webPushSubscribed(): Promise<boolean> {
  if (!webPushSupported) return false;
  const sub = await (await registration()).pushManager.getSubscription();
  return !!sub && Notification.permission === 'granted';
}

export function webPushBlocked(): boolean {
  return webPushSupported && Notification.permission === 'denied';
}

/** Returns false when the person said no to the browser's permission prompt. */
export async function enableWebPush(publicKey: string): Promise<boolean> {
  if (
    Notification.permission !== 'granted' &&
    (await Notification.requestPermission()) !== 'granted'
  )
    return false;
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  await post('/api/push/webpush', {
    subscription: sub.toJSON(),
    label: navigator.userAgent.slice(0, 60),
  });
  return true;
}

export async function disableWebPush(): Promise<void> {
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return;
  await api('/api/push/webpush', { method: 'DELETE', json: { endpoint: sub.endpoint } }).catch(
    () => undefined,
  );
  await sub.unsubscribe();
}
