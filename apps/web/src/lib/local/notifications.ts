/**
 * The bell on Today. Until Cloud Functions deliver notifications (docs/launch-plan.md, Phase 2),
 * the list is worked out on the phone from what Firestore already says: incoming friend requests,
 * challenge invites, finished challenges and nudges. Which ones were read is kept with the prefs.
 */
import {
  NOTIFICATION_KINDS,
  ordinal,
  wantsNotification,
  type AppNotification,
  type NotificationKind,
  type NotificationPrefs,
  type NotificationPrefsResponse,
  type NotificationsPage,
} from '@gauntlet/shared';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { cloud, hasCloud } from './ctx';
import { getPref, setPref } from './prefs';
import { route } from './router';
import { publicUser } from './users';

async function prefs(): Promise<NotificationPrefs> {
  return getPref<NotificationPrefs>('notificationPrefs', {});
}

async function readIds(): Promise<Set<string>> {
  return new Set(await getPref<string[]>('notificationsRead', []));
}

/** Everything the bell should show, newest first. */
export async function buildNotifications(): Promise<AppNotification[]> {
  if (!hasCloud()) return [];
  const { db, uid } = cloud();
  const out: Omit<AppNotification, 'read'>[] = [];

  const requests = await getDocs(query(collection(db, 'friendRequests'), where('to', '==', uid)));
  for (const d of requests.docs) {
    const x = d.data();
    out.push({
      id: `fr:${d.id}`,
      kind: 'friend_request',
      title: `${publicUser(x.from, x.fromName).displayName} wants to be friends`,
      body: 'Accept to invite each other to challenges.',
      url: '/friends',
      createdAt: x.created?.toDate?.().toISOString() ?? new Date().toISOString(),
    });
  }

  const { listMine } = await import('./challenges');
  for (const c of await listMine()) {
    if (c.myState === 'invited' && c.status !== 'completed')
      out.push({
        id: `inv:${c.id}`,
        kind: 'challenge_invite',
        title: `You're invited: ${c.name}`,
        body: `${c.metricLabel}. Open it to join.`,
        url: `/c/${c.id}`,
        createdAt: `${c.startDate}T00:00:00.000Z`,
      });
    if (c.myState === 'joined' && c.status === 'completed' && !c.solo) {
      const n = c.teams?.length ?? c.participantCount;
      const body =
        c.myRank == null || c.myScore == null
          ? 'The challenge has ended.'
          : c.myRank === 1
            ? 'You won!'
            : `You finished ${ordinal(c.myRank)} of ${n}.`;
      out.push({
        id: `fin:${c.id}`,
        kind: 'challenge_finished',
        title: `${c.name} is over`,
        body,
        url: `/c/${c.id}/result`,
        createdAt: `${c.endDate}T23:59:00.000Z`,
      });
    }
  }

  const p = await prefs();
  const read = await readIds();
  return out
    .filter((n) => wantsNotification(p, n.kind))
    .map((n) => ({ ...n, read: read.has(n.id) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

route('GET /api/notifications', async (): Promise<NotificationsPage> => ({
  items: await buildNotifications(),
  nextBefore: null,
}));

route('GET /api/notifications/unread-count', async () => ({
  count: (await buildNotifications()).filter((n) => !n.read).length,
}));

route('POST /api/notifications/:id/read', async ({ params }) => {
  const read = await readIds();
  read.add(params.id!);
  await setPref('notificationsRead', [...read].slice(-500));
  return { ok: true };
});

route('POST /api/notifications/read-all', async () => {
  const read = await readIds();
  for (const n of await buildNotifications()) read.add(n.id);
  await setPref('notificationsRead', [...read].slice(-500));
  return { ok: true };
});

route('GET /api/me/notification-prefs', async (): Promise<NotificationPrefsResponse> => {
  const p = await prefs();
  return {
    kinds: (Object.keys(NOTIFICATION_KINDS) as NotificationKind[])
      .filter((k) => !('alwaysOn' in NOTIFICATION_KINDS[k]))
      .map((kind) => ({
        kind,
        label: NOTIFICATION_KINDS[kind].label,
        enabled: wantsNotification(p, kind),
      })),
  };
});

route('PUT /api/me/notification-prefs', async ({ body }) => {
  const next = { ...(await prefs()), ...((body as { prefs?: NotificationPrefs })?.prefs ?? {}) };
  await setPref('notificationPrefs', next);
  const { dispatch } = await import('./router');
  return dispatch('GET', '/api/me/notification-prefs', undefined);
});

/** Pushes arrive with Cloud Messaging (Phase 2); there is no Web Push key to hand out. */
route('GET /api/push/config', () => ({ webPush: null }));
route('POST /api/push/device', () => ({ token: '' }));
route('POST /api/push/device/revoke', () => ({ ok: true }));
