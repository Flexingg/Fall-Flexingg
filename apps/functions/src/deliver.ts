/**
 * Delivering a notice: into the person's inbox (`users/{uid}/apps/gauntlet/inbox/{id}`, which the
 * app's bell reads) and, when they have the app on a phone, as a push through Cloud Messaging.
 * Their notification settings (`users/{uid}/apps/gauntlet`, field `prefs.notificationPrefs`) decide.
 */
import { wantsNotification, type NotificationPrefs } from '@gauntlet/shared';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import type { Notice } from './logic.js';

const appDoc = (uid: string) => getFirestore().doc(`users/${uid}/apps/gauntlet`);

/** Firestore ids can't hold "/". */
export const inboxId = (id: string) => id.replace(/\//g, '_').slice(0, 500);

/** FCM errors that mean the token will never work again. */
const DEAD_TOKEN = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

export async function deliver(uid: string, n: Notice): Promise<boolean> {
  const db = getFirestore();
  const app = await appDoc(uid).get();
  const prefs = (app.get('prefs.notificationPrefs') as NotificationPrefs | undefined) ?? {};
  if (!wantsNotification(prefs, n.kind)) return false;

  const ref = appDoc(uid).collection('inbox').doc(inboxId(n.id));
  // A retried trigger must not push twice: only the first write of this id goes on to push.
  const fresh = await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    tx.set(ref, {
      kind: n.kind,
      title: n.title,
      body: n.body,
      url: n.url,
      created: FieldValue.serverTimestamp(),
      read: false,
    });
    return true;
  });
  if (!fresh) return false;

  const devices = await appDoc(uid).collection('devices').get();
  const tokens = devices.docs
    .map((d) => d.get('token') as unknown)
    .filter((t): t is string => typeof t === 'string');
  if (tokens.length === 0) return true;
  try {
    const res = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title: n.title, body: n.body },
      data: { id: inboxId(n.id), kind: n.kind, url: n.url ?? '' },
      android: { notification: { channelId: 'gauntlet', tag: inboxId(n.id) } },
      apns: { payload: { aps: { threadId: n.kind } } },
    });
    await Promise.all(
      res.responses.map((r, i) =>
        !r.success && r.error && DEAD_TOKEN.has(r.error.code)
          ? devices.docs.find((d) => d.get('token') === tokens[i])?.ref.delete()
          : undefined,
      ),
    );
  } catch (err) {
    logger.warn('push failed', { uid, err: String(err) });
  }
  return true;
}
