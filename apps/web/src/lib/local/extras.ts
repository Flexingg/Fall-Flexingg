/**
 * Smaller routes: a challenge's "Show events" (your own workouts; friends' stay on their phones),
 * the featured challenge on Today, moving yourself between teams, and placeholders for screens
 * that come back in later phases (reviews, recaps, badges for other people).
 */
import type { ChallengeEvent, ChallengeEventsResponse, ReviewList } from '@gauntlet/shared';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { badRequest, forbidden } from '../apiError';
import { getChallenge, challengeStatus } from './challenges';
import { account, cloud, localStore } from './ctx';
import { getPref, setPref } from './prefs';
import { dispatch, route } from './router';
import { getUsers, publicUser } from './users';

const notYet = () => {
  throw badRequest('This comes in a later version of Gauntlet.');
};

route(
  'GET /api/challenges/:id/events',
  async ({ params, query }): Promise<ChallengeEventsResponse> => {
    const { uid } = cloud();
    const ch = await getChallenge(params.id!);
    if (!ch.members.includes(uid)) throw forbidden('Join the challenge to see its events');
    const date = query.get('date') ?? '';
    const a = account();
    const mine = (await localStore.listEvents({ from: date, to: date })).map(
      (e): ChallengeEvent => ({
        id: e.id,
        kind: 'workout',
        title: e.label,
        detail: [
          e.durationMin ? `${Math.round(e.durationMin)} min` : null,
          e.distanceMeters ? `${(e.distanceMeters / 1000).toFixed(1)} km` : null,
          e.calories ? `${Math.round(e.calories)} kcal` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        source: e.source,
        workoutId: e.id,
      }),
    );
    const others = ch.members.filter((m) => m !== uid);
    const names = await getUsers(others);
    return {
      date,
      groups: [
        {
          user: publicUser(uid, a.displayName),
          isMe: true,
          status: 'ok',
          events: mine,
        },
        // Workouts never leave a phone, so friends' details aren't available here.
        ...others.map((id) => ({
          user: names.get(id) ?? publicUser(id, null),
          isMe: false,
          status: 'hidden' as const,
          events: [],
        })),
      ],
      more: 0,
    };
  },
);

route('PATCH /api/challenges/:id/featured', async ({ params, body }) => {
  const on = !!(body as { featured?: boolean })?.featured;
  const current = await getPref<string | null>('featuredChallenge', null);
  if (on) await setPref('featuredChallenge', params.id);
  else if (current === params.id) await setPref('featuredChallenge', null);
  return dispatch('GET', `/api/challenges/${params.id}`, undefined);
});

/** Each person picks their own team (a score document only its owner may write). */
route('PATCH /api/challenges/:id/teams/:team/members', async ({ params, body }) => {
  const { db, uid } = cloud();
  const ids = (body as { userIds?: string[] })?.userIds ?? [];
  if (ids.some((id) => id !== uid)) throw badRequest('Everyone picks their own team.');
  const ch = await getChallenge(params.id!);
  if (challengeStatus(ch) !== 'upcoming') throw badRequest('Teams are locked once it starts.');
  if (!ch.teams?.[params.team!]) throw badRequest('No such team');
  await setDoc(
    doc(db, 'challenges', ch.id, 'scores', uid),
    { teamId: params.team, updated: serverTimestamp() },
    { merge: true },
  );
  return dispatch('GET', `/api/challenges/${ch.id}`, undefined);
});

route('GET /api/workouts/:id', ({ params }) =>
  dispatch('GET', `/api/me/workouts/${encodeURIComponent(params.id!)}`, undefined),
);

route('GET /api/me/reviews', (): ReviewList => ({ months: [], years: [] }));
route('GET /api/me/review/:period', notYet);
route('GET /api/me/recap/:week', notYet);
route('GET /api/users/:id/heatmap', notYet);
route('GET /api/users/:id/compare', notYet);
route('GET /api/badges/race', notYet);
route('POST /api/me/keep-account', () => ({ ok: true }));
