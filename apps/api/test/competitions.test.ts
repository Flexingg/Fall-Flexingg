import type { ChallengeDetail } from '@gauntlet/shared';
import { SparkyClient } from '@gauntlet/sparky';
import { FakeSparky } from '@gauntlet/sparky/testing';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { AppContext } from '../src/context.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { syncUser } from '../src/services/sync.js';

/**
 * Sleep-stage and speed-race challenges: how they are created (health sharing must be explicit),
 * how each way of winning ranks (lower is better for a race time), and that people outside the
 * challenge never see the values.
 */
const DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5433/gauntlet_test';
const fake = new FakeSparky();
const clock = new Date('2026-10-05T18:00:00Z');
let app: FastifyInstance;
let ctx: AppContext;
let closeDb: () => Promise<void>;
const ids: Record<string, string> = {};
const tokens: Record<string, string> = {};
const names = ['ann', 'ben', 'cat'] as const;
const sp = Object.fromEntries(
  names.map((n) => [
    n,
    fake.addUser({ id: `u-${n}`, email: `${n}@example.com`, password: 'pw', name: n }),
  ]),
);

async function raw(who: string, method: string, url: string, payload?: unknown) {
  return app.inject({
    method: method as 'GET',
    url,
    payload: payload as object,
    headers: { 'x-gauntlet-client': 'native', authorization: `Bearer ${tokens[who]}` },
  });
}
async function call<T>(who: string, method: string, url: string, payload?: unknown): Promise<T> {
  const res = await raw(who, method, url, payload);
  if (res.statusCode >= 400) throw new Error(`${method} ${url} -> ${res.statusCode}: ${res.body}`);
  return res.json() as T;
}

/** A night ending on `date`: awake 10 min, light 60, deep `deepMin`, REM 30, awake 5, light 30. */
function night(date: string, deepMin: number) {
  const prev = new Date(Date.parse(`${date}T00:00:00Z`) - 3 * 3600_000); // bed at 21:00 the day before
  let t = prev.getTime();
  const stage = (type: string, min: number) => {
    const s = { stage_type: type, start_time: new Date(t).toISOString() };
    t += min * 60_000;
    return { ...s, end_time: new Date(t).toISOString() };
  };
  const stage_events = [
    stage('awake', 10),
    stage('light', 60),
    stage('deep', deepMin),
    stage('rem', 30),
    stage('awake', 5),
    stage('light', 30),
  ];
  return {
    entry_date: date,
    source: 'garmin',
    bedtime: prev.toISOString(),
    wake_time: new Date(t).toISOString(),
    stage_events,
  };
}

beforeAll(async () => {
  const { db, client } = createDb(DB_URL);
  await db.execute(
    sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`,
  );
  await runMigrations(db);
  const cfg = loadConfig({
    DATABASE_URL: DB_URL,
    SPARKY_URL: fake.baseUrl,
    PUBLIC_WEB_URL: 'https://gauntlet.test',
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
    ENCRYPTION_KEY: Buffer.alloc(32, 5).toString('base64'),
    SYNC_INTERVAL_MINUTES: '0',
  });
  ({ app, ctx } = await buildApp({
    db,
    cfg,
    sparky: new SparkyClient({ baseUrl: fake.baseUrl, fetch: fake.fetch }),
    now: () => clock,
  }));
  closeDb = () => client.end();
  for (const n of names) {
    const r = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { method: 'api_key', apiKey: fake.mintKey(`u-${n}`) },
      headers: { 'x-gauntlet-client': 'native' },
    });
    const body = r.json() as { accessToken: string; user: { id: string } };
    tokens[n] = body.accessToken;
    ids[n] = body.user.id;
  }
  // ann and ben are friends; cat is a stranger.
  const inv = await call<{ code: string }>('ann', 'POST', '/api/invites', { kind: 'friend' });
  await call('ben', 'POST', `/api/invites/${inv.code}/accept`);

  // Deep sleep: ann 60 + 90 min (average 75, best 90); ben 48 + 120 min (average 84, best 120).
  sp.ann!.sleep.push(night('2026-10-02', 60), night('2026-10-03', 90));
  sp.ben!.sleep.push(night('2026-10-02', 48), night('2026-10-03', 120));
  // A night with only the placeholder stage never counts toward stage metrics.
  sp.ben!.sleep.push({
    entry_date: '2026-10-04',
    source: 'garmin',
    bedtime: '2026-10-03T23:00:00Z',
    wake_time: '2026-10-04T07:00:00Z',
    stage_events: [
      { stage_type: 'light', start_time: '2026-10-03T23:00:00Z', end_time: '2026-10-04T07:00:00Z' },
    ],
  });
  // Runs: ann 5 km in 24:00 and 6 km in 33:00 (5:30 /km); ben 8 km in 36:00 (4:30 /km), 4 km runs too short.
  const run = (who: 'ann' | 'ben' | 'cat', date: string, km: number, min: number) =>
    sp[who]!.exerciseEntries.push({
      entry_date: date,
      exercise_name: 'Running',
      duration_minutes: min,
      calories_burned: km * 60,
      distance: km,
      exercise_source: `s-${who}-${date}`,
    });
  run('ann', '2026-10-02', 5, 24);
  run('ann', '2026-10-03', 6, 33);
  run('ben', '2026-10-02', 8, 36);
  run('ben', '2026-10-03', 4, 16);
  run('cat', '2026-10-02', 5, 20);
  // Private health data nobody else may see.
  sp.ann!.categories.push({ id: 'cat-hrv', name: 'hrv', frequency: 'Daily', data_type: 'numeric' });
  sp.ann!.custom['cat-hrv'] = [
    { date: '2026-10-02', value: '61', timestamp: '2026-10-02T06:00:00Z' },
  ];
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

const make = (who: string, body: Record<string, unknown>) =>
  call<ChallengeDetail>(who, 'POST', '/api/challenges', {
    startDate: '2026-10-01',
    endDate: '2026-10-05',
    timezone: 'UTC',
    ...body,
  });
async function settle() {
  await Promise.all(names.map((n) => syncUser(ctx, ids[n]!)));
}

describe('sleep stage challenges', () => {
  let avgId = '';
  let bestId = '';

  it('needs the creator to say everyone will see the values', async () => {
    const body = {
      name: 'Deep',
      metric: 'sleep_deep',
      scoring: 'daily_avg',
      inviteUserIds: [ids.ben],
    };
    const refused = await raw('ann', 'POST', '/api/challenges', {
      ...body,
      startDate: '2026-10-01',
      endDate: '2026-10-05',
      timezone: 'UTC',
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ code: 'health_consent' });
    expect(refused.json().error ?? refused.json().message).toContain("each other's deep sleep");

    const avg = await make('ann', { ...body, name: 'Deep average', shareHealth: true });
    avgId = avg.id;
    expect(avg).toMatchObject({
      lowerIsBetter: false,
      metricLabel: 'Average deep sleep',
      unit: 'hm',
    });
    const best = await make('ann', {
      ...body,
      name: 'Deep best night',
      scoring: 'best_day',
      shareHealth: true,
    });
    bestId = best.id;
    for (const id of [avgId, bestId])
      await call('ben', 'POST', `/api/challenges/${id}/respond`, { accept: true });
    await settle();
  });

  it('ranks the average per night and the best single night differently', async () => {
    const avg = await call<ChallengeDetail>('ann', 'GET', `/api/challenges/${avgId}`);
    expect(avg.standings.map((s) => [s.user.displayName, s.score])).toEqual([
      ['ben', 1.4], // (0.8 h + 2 h) / 2 nights: the placeholder night is not counted
      ['ann', 1.25],
    ]);
    const best = await call<ChallengeDetail>('ann', 'GET', `/api/challenges/${bestId}`);
    expect(best.metricLabel).toBe('Best night of deep sleep');
    expect(best.standings.map((s) => [s.user.displayName, s.score])).toEqual([
      ['ben', 2],
      ['ann', 1.5],
    ]);
  });

  it('refuses a way of winning the metric does not offer', async () => {
    const res = await raw('ann', 'POST', '/api/challenges', {
      name: 'x',
      metric: 'sleep_deep',
      scoring: 'race_to_goal',
      goal: 10,
      shareHealth: true,
      startDate: '2026-10-01',
      endDate: '2026-10-05',
      timezone: 'UTC',
    });
    expect(res.statusCode).toBe(400);
  });

  it('ranks the fewest minutes asleep-delay first (lower is better)', async () => {
    const ch = await make('ann', {
      name: 'Nod off',
      metric: 'sleep_latency',
      scoring: 'daily_avg',
      inviteUserIds: [ids.ben],
      shareHealth: true,
    });
    await call('ben', 'POST', `/api/challenges/${ch.id}/respond`, { accept: true });
    // Both nights start with 10 minutes awake: equal, so a tie at rank 1.
    const d = await call<ChallengeDetail>('ann', 'GET', `/api/challenges/${ch.id}`);
    expect(d.lowerIsBetter).toBe(true);
    expect(d.standings.map((s) => s.score)).toEqual([10, 10]);
  });

  it('shows the values only to people in the challenge, and nothing else of theirs', async () => {
    expect((await raw('cat', 'GET', `/api/challenges/${avgId}`)).statusCode).toBe(403);
    expect((await raw('cat', 'GET', `/api/challenges/${avgId}/progress`)).statusCode).toBe(403);
    const seen = (await raw('ben', 'GET', `/api/challenges/${avgId}`)).body;
    for (const other of ['sleep_light', 'sleep_rem', 'hrv', 'sleep_efficiency', '"61"'])
      expect(seen).not.toContain(other);
    // Ann's heart rate variability is hers: no challenge on it, so it never leaves her account.
    const mine = await raw('ann', 'GET', '/api/me/day?date=2026-10-02');
    expect(mine.statusCode).toBe(200);
    const theirs = await raw('ben', 'GET', '/api/me/day?date=2026-10-02');
    expect(theirs.body).not.toContain('Heart rate variability');
  });
});

describe('speed race challenges', () => {
  it('ranks the quickest time first, as the best effort or as the average', async () => {
    const best = await make('ann', {
      name: 'Fastest 5K',
      metric: 'pace:run:5000',
      scoring: 'best_day',
      inviteUserIds: [ids.ben],
    });
    const avg = await make('ann', {
      name: 'Average 5K',
      metric: 'pace:run:5000',
      scoring: 'daily_avg',
      inviteUserIds: [ids.ben],
    });
    for (const c of [best, avg]) {
      await call('ben', 'POST', `/api/challenges/${c.id}/respond`, { accept: true });
      expect(c).toMatchObject({ lowerIsBetter: true, unit: 'time' });
    }
    await settle();
    const b = await call<ChallengeDetail>('ann', 'GET', `/api/challenges/${best.id}`);
    expect(b.metricLabel).toBe('Fastest 5K');
    // ben: 8 km in 36:00 is 4:30 /km, 22:30 for 5K (the 4 km run is too short). ann: 5K in 24:00.
    expect(b.standings.map((s) => [s.user.displayName, s.score])).toEqual([
      ['ben', 1350],
      ['ann', 1440],
    ]);
    expect(b.myRank).toBe(2);
    const a = await call<ChallengeDetail>('ann', 'GET', `/api/challenges/${avg.id}`);
    expect(a.metricLabel).toBe('Average 5K time');
    // ann averages her 24:00 and 27:30 (5:30 /km); ben only has one qualifying day.
    expect(a.standings.map((s) => [s.user.displayName, s.score])).toEqual([
      ['ben', 1350],
      ['ann', 1545],
    ]);
    expect(b.gap).toMatchObject({ amount: 90, ahead: true });
  });

  it('does not list the challenge for a stranger who also ran', async () => {
    const list = await call<ChallengeDetail[]>('cat', 'GET', '/api/challenges');
    expect(list).toHaveLength(0);
  });

  it('refuses a race distance that is not possible', async () => {
    const res = await raw('ann', 'POST', '/api/challenges', {
      name: 'Tiny',
      metric: 'pace:run:50',
      scoring: 'best_day',
      startDate: '2026-10-01',
      endDate: '2026-10-05',
      timezone: 'UTC',
    });
    expect(res.statusCode).toBe(400);
  });
});
