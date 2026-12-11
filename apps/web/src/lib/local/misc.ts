/**
 * The smaller screens: workouts, profile, nudges, the challenge feed, badges (placeholder until the
 * badge engine runs on the phone), and the data-source screens.
 */
import {
  addDays,
  initials,
  levelFor,
  longestRun,
  milestones,
  type AllTimeStats,
  type BadgeSummary,
  type FeedEvent,
  type NudgeStatus,
  type ProfileResponse,
  type Trophy,
  type WorkoutDetail,
  type WorkoutSummary,
  type WorkoutsResponse,
} from '@gauntlet/shared';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { badRequest, notFound } from '../apiError';
import { account, cloud, localStore, today } from './ctx';
import { getPref, setPref } from './prefs';
import { route } from './router';
import { getUser } from './users';

// ---------------------------------------------------------------- workouts

const round1 = (n: number) => Math.round(n * 10) / 10;

function summaryLine(minutes: number | null, kcal: number | null, km: number | null): string {
  return [
    minutes ? `${Math.round(minutes)} min` : null,
    km ? `${round1(km)} km` : null,
    kcal ? `${Math.round(kcal)} kcal` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function toSummary(e: Awaited<ReturnType<typeof localStore.listEvents>>[number]): WorkoutSummary {
  const km = e.distanceMeters ? e.distanceMeters / 1000 : null;
  const minutes = e.durationMin ?? null;
  const kcal = e.calories ?? null;
  return {
    id: e.id,
    date: e.date,
    startedAt: e.startTime ?? null,
    name: e.label.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()),
    kind: e.sport === 'strength' ? 'strength' : 'cardio',
    source: e.source,
    minutes,
    kcal,
    distanceKm: km,
    volumeKg: null,
    summary: summaryLine(minutes, kcal, km),
  };
}

route('GET /api/me/workouts', async ({ query }): Promise<WorkoutsResponse> => {
  const days = Math.min(Math.max(Number(query.get('days') ?? 30) || 30, 1), 90);
  const t = today();
  const list = await localStore.listEvents({ from: addDays(t, -days + 1), to: t });
  return { workouts: list.map(toSummary) };
});

route('GET /api/me/workouts/:id', async ({ params }): Promise<WorkoutDetail> => {
  const e = await localStore.getEvent(params.id!);
  if (!e) throw notFound('Workout not found');
  const a = account();
  return {
    ...toSummary(e),
    avgHeartRate: null,
    exercises: [],
    owner: { id: a.uid, displayName: a.displayName, isMe: true },
  };
});

// ---------------------------------------------------------------- profile

async function allTimeStats(): Promise<AllTimeStats> {
  const rows = await localStore.mergedRows({ from: addDays(today(), -800) });
  const sum = (m: string) => rows.filter((r) => r.metric === m).reduce((a, r) => a + r.value, 0);
  const best = (m: string) => {
    const v = rows.filter((r) => r.metric === m).map((r) => r.value);
    return v.length ? Math.max(...v) : null;
  };
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const tenK = rows.filter((r) => r.metric === 'steps' && r.value >= 10_000).map((r) => r.date);
  return {
    since: dates[0] ?? null,
    daysTracked: dates.length,
    totals: {
      steps: sum('steps'),
      distanceKm: round1(sum('distance')),
      activeMinutes: sum('active_minutes'),
      activeCalories: sum('active_calories'),
      workouts: sum('workouts'),
      liftVolumeKg: 0,
      liftSets: 0,
      fastHours: 0,
    },
    bests: {
      steps: best('steps'),
      distanceKm: best('distance'),
      liftVolumeKg: null,
      longestFastHours: null,
      stepStreakDays: longestRun(tenK),
    },
  };
}

route('GET /api/users/:id/profile', async ({ params }): Promise<ProfileResponse> => {
  const a = account();
  const isMe = params.id === a.uid || params.id === 'me';
  const { listMine } = await import('./challenges');
  if (isMe) {
    const finished = a.cloud
      ? (await listMine()).filter((c) => c.status === 'completed' && !c.solo)
      : [];
    const list: Trophy[] = finished
      .filter((c) => c.myRank != null && c.myRank <= 3 && c.myScore != null)
      .map((c) => ({
        challengeId: c.id,
        name: c.name,
        rank: c.myRank!,
        field: c.participantCount,
        endDate: c.endDate,
        metricLabel: c.metricLabel,
      }))
      .sort((x, y) => y.endDate.localeCompare(x.endDate));
    const wins = list.filter((t) => t.rank === 1).length;
    const stats = await allTimeStats();
    return {
      user: {
        id: a.uid,
        displayName: a.displayName,
        initials: initials(a.displayName),
        handle: null,
        challenges: { played: finished.length, won: wins },
        friendship: 'me',
        visibility: 'private',
        memberSince: stats.since ?? today(),
      },
      trophies: {
        gold: wins,
        silver: list.filter((t) => t.rank === 2).length,
        bronze: list.filter((t) => t.rank === 3).length,
        list,
      },
      stats,
      milestones: milestones(stats, wins),
      shared: false,
    };
  }
  // Someone else: their name and your shared record. Their own stats stay on their phone.
  const u = await getUser(params.id!);
  const { friendUids } = await import('./friends');
  const friends = new Set(await friendUids().catch(() => []));
  return {
    user: {
      ...u,
      handle: null,
      challenges: { played: 0, won: 0 },
      friendship: friends.has(u.id) ? 'friends' : 'none',
      visibility: 'private',
      memberSince: today(),
    },
    trophies: { gold: 0, silver: 0, bronze: 0, list: [] },
    stats: null,
    milestones: null,
    shared: false,
  };
});

// ---------------------------------------------------------------- feed and nudges

route('GET /api/feed', (): FeedEvent[] => []);

const NUDGE_KEY = 'nudgesSent';
const NUDGE_HOURS = 12;

route('GET /api/nudges/status/:id', async ({ params }): Promise<NudgeStatus> => {
  const sent = await getPref<Record<string, string>>(NUDGE_KEY, {});
  const last = sent[params.id!];
  const retry = last ? Date.parse(last) + NUDGE_HOURS * 3_600_000 : 0;
  return retry > Date.now()
    ? { canNudge: false, retryAt: new Date(retry).toISOString() }
    : { canNudge: true, retryAt: null };
});

route('POST /api/nudges', async ({ body }) => {
  const { db, uid } = cloud();
  const b = (body ?? {}) as { userId?: string; challengeId?: string };
  if (!b.userId || !b.challengeId) throw badRequest('Pick who to nudge.');
  const sent = await getPref<Record<string, string>>(NUDGE_KEY, {});
  const last = sent[b.userId];
  if (last && Date.parse(last) + NUDGE_HOURS * 3_600_000 > Date.now())
    throw badRequest('You nudged them recently. Give them a moment.');
  await addDoc(collection(db, 'challenges', b.challengeId, 'feed'), {
    uid,
    kind: 'nudge',
    targetUid: b.userId,
    text: 'Nudge',
    created: serverTimestamp(),
  });
  await setPref(NUDGE_KEY, { ...sent, [b.userId]: new Date().toISOString() });
  return { ok: true };
});

// ---------------------------------------------------------------- badges (on the phone: later)

const noBadges = (): BadgeSummary => ({
  level: levelFor(0),
  earnedCount: 0,
  unseenCount: 0,
  latest: null,
});
route('GET /api/badges/summary', noBadges);
route('GET /api/badges/unseen', () => ({ badges: [], level: levelFor(0) }));
route('POST /api/badges/seen', () => ({ ok: true }));
route('PUT /api/me/showcase', () => ({ ok: true }));

// ---------------------------------------------------------------- data sources

route('GET /api/me/source-priority', () => {
  throw badRequest('Choose which app counts under Data sources → Phone apps.');
});
