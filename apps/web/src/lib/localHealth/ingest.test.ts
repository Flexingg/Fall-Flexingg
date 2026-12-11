import { describe, expect, it } from 'vitest';
import type { HcRecord } from '../healthRecords';
import { recordsToLocal } from './ingest';
import { LocalHealthStore, mergeLocalEntries, workoutRows, type KeyValueStore } from './store';

const rec = (r: Partial<HcRecord> & { type: string }): HcRecord =>
  ({ date: '2026-12-01', source: 'Pixel Watch', ...r }) as HcRecord;

const memory = (): KeyValueStore => {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => void (v == null ? m.delete(k) : m.set(k, v)),
  } as KeyValueStore;
};

describe('Health Connect records into day values', () => {
  it('converts units to the metric catalog’s', () => {
    const { metrics } = recordsToLocal(
      [
        rec({ type: 'step', value: 9412 }),
        rec({ type: 'distance', value: 7250 }),
        rec({ type: 'water', value: 1500 }),
        rec({ type: 'resting_heart_rate', value: 54 }),
      ],
      1,
    );
    const by = Object.fromEntries(metrics.map((m) => [m.metric, m.value]));
    expect(by).toEqual({ steps: 9412, distance: 7.25, water: 1.5, resting_hr: 54 });
  });

  it('turns a night with stages into hours and stage metrics', () => {
    const { metrics, sleepDates } = recordsToLocal([
      rec({
        type: 'SleepSession',
        duration_in_seconds: 8 * 3600,
        deep_sleep_seconds: 3600,
        light_sleep_seconds: 4 * 3600,
        rem_sleep_seconds: 1.5 * 3600,
        awake_sleep_seconds: 1800,
      }),
    ]);
    const by = Object.fromEntries(metrics.map((m) => [m.metric, m.value]));
    expect(sleepDates).toEqual(['2026-12-01']);
    expect(by.sleep).toBe(6.5);
    expect(by.sleep_deep).toBe(1);
    expect(by.sleep_awake).toBe(30);
    expect(by.sleep_efficiency).toBe(81.3);
  });

  it('keeps a night without stages to its hours only', () => {
    const { metrics } = recordsToLocal([
      rec({
        type: 'SleepSession',
        duration_in_seconds: 7 * 3600,
        time_asleep_in_seconds: 6.5 * 3600,
      }),
    ]);
    expect(metrics.map((m) => m.metric)).toEqual(['sleep']);
  });

  it('reads workouts in minutes and skips stuck timers', () => {
    const { workouts } = recordsToLocal([
      rec({
        type: 'ExerciseSession',
        activityType: 'running',
        duration: 1800,
        distance: 5.1,
        source_id: 'a',
      }),
      rec({
        type: 'ExerciseSession',
        activityType: 'walking',
        duration: 30 * 3600,
        source_id: 'b',
      }),
    ]);
    expect(workouts).toHaveLength(1);
    expect(workouts[0]).toMatchObject({
      id: 'a',
      durationMin: 30,
      distanceMeters: 5100,
      sport: 'run',
    });
  });
});

describe('several apps reporting the same day', () => {
  const e = (source: string, value: number) => ({
    date: '2026-12-01',
    metric: 'steps',
    value,
    source,
    updatedAt: 1,
  });

  it('takes the highest without a preference, so watch + phone are not added up', () => {
    expect(mergeLocalEntries([e('Phone', 6000), e('Watch', 9000)])).toEqual([
      { date: '2026-12-01', metric: 'steps', value: 9000 },
    ]);
  });

  it('takes the preferred app when it reported', () => {
    expect(
      mergeLocalEntries([e('Phone', 6000), e('Watch', 9000)], { steps: ['Phone'] })[0]!.value,
    ).toBe(6000);
  });
});

describe('workouts into day metrics', () => {
  it('counts sessions, minutes and the longest run', () => {
    const rows = workoutRows([
      {
        id: '1',
        date: '2026-12-01',
        label: 'Run',
        sport: 'run',
        durationMin: 30,
        distanceMeters: 5000,
        source: 'x',
      },
      {
        id: '2',
        date: '2026-12-01',
        label: 'Run',
        sport: 'run',
        durationMin: 60,
        distanceMeters: 10000,
        source: 'x',
      },
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.metric, r.value]));
    expect(by).toMatchObject({ workouts: 2, active_minutes: 90, longest_run: 10 });
  });
});

describe('the on-phone store', () => {
  it('keeps what was saved and merges on read', async () => {
    const kv = memory();
    const a = new LocalHealthStore(kv);
    await a.upsertMetrics(recordsToLocal([rec({ type: 'step', value: 4000 })]).metrics);
    await a.upsertMetrics(recordsToLocal([rec({ type: 'step', value: 5000 })]).metrics);
    const b = new LocalHealthStore(kv);
    const rows = await b.mergedRows({ from: '2026-12-01', to: '2026-12-01' });
    expect(rows).toEqual([{ date: '2026-12-01', metric: 'steps', value: 5000 }]);
  });
});
