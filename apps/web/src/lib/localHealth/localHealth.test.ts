import { buildToday, computeStandings } from '@gauntlet/shared';
import { describe, expect, it } from 'vitest';
import {
  STORE_ACCESS_GROUPS,
  STORE_READ_TYPES,
  accessRows,
  accessSummary,
} from '../healthRecords';
import {
  LocalHealthStore,
  extractChallengeDailyScores,
  mapSaltToLocalMetrics,
  mergeLocalEntries,
  type KeyValueStore,
} from './index';

function memoryKv(): KeyValueStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      if (v === null) m.delete(k);
      else m.set(k, v);
    },
  };
}

describe('store-safe health permissions', () => {
  it('requests only the 12 core Gauntlet metrics with no clinical/medical vitals', () => {
    expect(STORE_READ_TYPES.length).toBe(12);
    expect(new Set(STORE_READ_TYPES).size).toBe(12);
    for (const forbidden of [
      'bloodPressure',
      'bloodGlucose',
      'oxygenSaturation',
      'respiratoryRate',
      'bodyTemperature',
      'basalBodyTemperature',
      'mindfulness',
    ]) {
      expect(STORE_READ_TYPES).not.toContain(forbidden);
    }
    expect(accessSummary(['steps', 'sleep', 'bloodPressure'], STORE_READ_TYPES)).toEqual({
      allowed: 2,
      total: 12,
    });
    expect(accessRows(['steps'], STORE_ACCESS_GROUPS).map((g) => g.title)).toEqual([
      'Activity',
      'Heart',
      'Sleep',
      'Body & Nutrition',
    ]);
  });
});

describe('LocalHealthStore & multi-source merge', () => {
  it('takes highest single source by default (never sums watch + phone) and respects source priority', () => {
    const entries = [
      { date: '2026-12-06', metric: 'steps', value: 6200, source: 'phone', updatedAt: 1 },
      { date: '2026-12-06', metric: 'steps', value: 9400, source: 'watch', updatedAt: 2 },
    ];
    expect(mergeLocalEntries(entries)).toEqual([
      { date: '2026-12-06', metric: 'steps', value: 9400 },
    ]);
    expect(mergeLocalEntries(entries, { steps: ['phone', 'watch'] })).toEqual([
      { date: '2026-12-06', metric: 'steps', value: 6200 },
    ]);
  });

  it('persists on-device and feeds @gauntlet/shared buildToday directly with zero server', async () => {
    const kv = memoryKv();
    const store = new LocalHealthStore(kv);
    await store.upsertMetrics([
      { date: '2026-12-06', metric: 'steps', value: 8500, source: 'health_connect', updatedAt: 10 },
      { date: '2026-12-06', metric: 'active_calories', value: 420, source: 'health_connect', updatedAt: 10 },
      { date: '2026-12-06', metric: 'active_minutes', value: 35, source: 'health_connect', updatedAt: 10 },
    ]);

    // Reload from persisted KV to verify round-trip
    const reloaded = new LocalHealthStore(kv);
    const rows = await reloaded.mergedRows({ from: '2026-12-06', to: '2026-12-06' });
    const today = buildToday(rows, '2026-12-06');
    expect(today.metrics.find((m) => m.key === 'steps')?.value).toBe(8500);
    expect(today.metrics.find((m) => m.key === 'active_calories')?.value).toBe(420);
    expect(today.metrics.find((m) => m.key === 'active_minutes')?.value).toBe(35);
  });
});

describe('mapSaltToLocalMetrics', () => {
  it('derives nutrition adherence, water goal %, local weight (kg), and fasts from Salt docs', () => {
    const rows = mapSaltToLocalMetrics({
      nowMs: 1000,
      goals: {
        target_calories: 2000,
        target_protein: 150,
        target_carbs: 200,
        target_fat: 65,
        target_water_ml: 2500,
      },
      entries: [
        { entryDate: '2026-12-06', calories: 1000, protein: 75, carbs: 100, fat: 32.5 },
        { entryDate: '2026-12-06', calories: 1000, protein: 75, carbs: 100, fat: 32.5 },
        { entryDate: '2026-12-06', calories: 999, deleted: true },
      ],
      water: [
        { entryDate: '2026-12-06', waterMl: 1000 },
        { entryDate: '2026-12-06', waterMl: 1000 },
      ],
      weight: [{ entryDate: '2026-12-06', weight: 200, unit: 'lb' }],
      fasts: [
        {
          startTime: Date.UTC(2026, 11, 5, 20, 0),
          endTime: Date.UTC(2026, 11, 6, 12, 0),
          status: 'completed',
        },
      ],
    });

    const val = (m: string) => rows.find((r) => r.metric === m)?.value;
    expect(val('calories_in')).toBe(2000);
    expect(val('calorie_adherence')).toBe(100);
    expect(val('macro_adherence')).toBe(100);
    expect(val('water')).toBe(2000);
    expect(val('water_goal')).toBe(80);
    expect(val('weight')).toBeCloseTo(90.72, 1);
    expect(val('fast_hours')).toBe(16);
    expect(val('fasts_completed')).toBe(1);
  });
});

describe('extractChallengeDailyScores (privacy-preserving publisher)', () => {
  it('emits only the joined challenge metric & date window, and never leaks raw weight', () => {
    const localRows = [
      { date: '2026-11-30', metric: 'steps', value: 12000 }, // out of window
      { date: '2026-12-01', metric: 'steps', value: 9000 },
      { date: '2026-12-02', metric: 'steps', value: 11000 },
      { date: '2026-12-01', metric: 'resting_hr', value: 58 }, // unjoined metric
      { date: '2026-12-01', metric: 'weight', value: 90 },
      { date: '2026-12-02', metric: 'weight', value: 85 },
    ];

    const stepScores = extractChallengeDailyScores(localRows, {
      metric: 'steps',
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    expect(stepScores).toEqual({ '2026-12-01': 9000, '2026-12-02': 11000 });

    // Weight goal: lose 10 kg starting from 90 kg -> 85 kg = 50% of goal reached (raw weight never emitted)
    const weightPct = extractChallengeDailyScores(localRows, {
      metric: 'weight_goal',
      startDate: '2026-12-01',
      endDate: '2026-12-07',
      weightGoal: { direction: 'lose', targetType: 'kg', target: 10 },
    });
    expect(weightPct).toEqual({ '2026-12-01': 0, '2026-12-02': 50 });

    // Scores plug directly into @gauntlet/shared computeStandings
    const standings = computeStandings(
      {
        scoring: 'total',
        aggregate: 'sum',
        lowerIsBetter: false,
        startDate: '2026-12-01',
        endDate: '2026-12-07',
        asOf: '2026-12-02',
      },
      [
        {
          userId: 'alice',
          days: Object.entries(stepScores).map(([date, value]) => ({ date, value })),
        },
      ],
    );
    expect(standings[0]?.score).toBe(20000);
  });
});
