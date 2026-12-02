import { describe, expect, it } from 'vitest';
import { mergeDaily, type MergeInput } from '../src/merge.js';
import { combineNights, nightStages, sleepEfficiency } from '../src/sleepStages.js';

const empty: MergeInput = {
  start: '2026-10-01',
  end: '2026-10-03',
  daily: [],
  checkIns: [],
  custom: {},
  exerciseDays: [],
  exerciseEntries: [],
  sleep: [],
  customMetrics: {},
};
const val = (rows: ReturnType<typeof mergeDaily>, date: string, metric: string) =>
  rows.find((r) => r.date === date && r.metric === metric)?.value;

const st = (type: string, from: string, to: string) => ({
  stage_type: type,
  start_time: `2026-10-02T${from}:00Z`,
  end_time: `2026-10-02T${to}:00Z`,
});
// 22:00 bed, awake 20 min, light 2h, deep 1h, rem 1h, awake 10 min, light 2h, wake 06:30 (8.5 h in bed).
const realNight = {
  entry_date: '2026-10-02',
  source: 'garmin',
  bedtime: '2026-10-01T22:00:00Z',
  wake_time: '2026-10-02T06:30:00Z',
  stage_events: [
    { stage_type: 'awake', start_time: '2026-10-01T22:00:00Z', end_time: '2026-10-01T22:20:00Z' },
    { stage_type: 'light', start_time: '2026-10-01T22:20:00Z', end_time: '2026-10-02T00:20:00Z' },
    { stage_type: 'deep', start_time: '2026-10-02T00:20:00Z', end_time: '2026-10-02T01:20:00Z' },
    { stage_type: 'rem', start_time: '2026-10-02T01:20:00Z', end_time: '2026-10-02T02:20:00Z' },
    { stage_type: 'awake', start_time: '2026-10-02T02:20:00Z', end_time: '2026-10-02T02:30:00Z' },
    { stage_type: 'light', start_time: '2026-10-02T02:30:00Z', end_time: '2026-10-02T04:30:00Z' },
  ],
};

describe('sleep stage metrics', () => {
  it('works out deep, light, REM, awake, latency and efficiency from stored stages', () => {
    const rows = mergeDaily({ ...empty, sleep: [realNight] });
    expect(val(rows, '2026-10-02', 'sleep_deep')).toBe(1);
    expect(val(rows, '2026-10-02', 'sleep_light')).toBe(4);
    expect(val(rows, '2026-10-02', 'sleep_rem')).toBe(1);
    expect(val(rows, '2026-10-02', 'sleep_awake')).toBe(30); // minutes
    expect(val(rows, '2026-10-02', 'sleep_latency')).toBe(20); // minutes to the first sleep stage
    // 6 h asleep of 8.5 h in bed.
    expect(val(rows, '2026-10-02', 'sleep_efficiency')).toBeCloseTo((6 / 8.5) * 100, 1);
    expect(val(rows, '2026-10-02', 'sleep')).toBe(6);
  });

  it('skips nights whose only stage is the whole-session placeholder', () => {
    const rows = mergeDaily({
      ...empty,
      sleep: [
        {
          entry_date: '2026-10-02',
          source: 'Health Connect',
          bedtime: '2026-10-01T23:00:00Z',
          wake_time: '2026-10-02T07:00:00Z',
          stage_events: [
            {
              stage_type: 'light',
              start_time: '2026-10-01T23:00:00Z',
              end_time: '2026-10-02T07:00:00Z',
              duration_in_seconds: 28800,
            },
          ],
        },
      ],
    });
    expect(val(rows, '2026-10-02', 'sleep')).toBe(8); // total sleep still counts
    for (const m of ['sleep_deep', 'sleep_light', 'sleep_rem', 'sleep_awake', 'sleep_latency'])
      expect(val(rows, '2026-10-02', m)).toBeUndefined();
    expect(val(rows, '2026-10-02', 'sleep_efficiency')).toBeUndefined();
  });

  it('leaves latency out when the tracker started at sleep onset, or waited hours', () => {
    expect(
      nightStages([st('deep', '23:00', '23:30'), st('light', '23:30', '23:50')], {
        bedtime: '2026-10-02T23:00:00Z',
        wake_time: '2026-10-02T23:50:00Z',
      })?.latencyMinutes,
    ).toBeNull();
    expect(
      nightStages([st('awake', '19:00', '23:50'), st('deep', '23:50', '23:59')], {
        bedtime: '2026-10-02T19:00:00Z',
        wake_time: '2026-10-02T23:59:00Z',
      })?.latencyMinutes,
    ).toBeNull();
  });

  it('follows the source whose sleep counted', () => {
    // The manual entry has more sleep and wins; it has no stages, so there are no stage metrics.
    const rows = mergeDaily({
      ...empty,
      sleep: [
        realNight,
        { entry_date: '2026-10-02', source: 'manual', time_asleep_in_seconds: 9 * 3600 },
      ],
    });
    expect(val(rows, '2026-10-02', 'sleep')).toBe(9);
    expect(val(rows, '2026-10-02', 'sleep_deep')).toBeUndefined();
    // With the Garmin source preferred, its stages show.
    const pref = mergeDaily({
      ...empty,
      priorities: { sleep: ['garmin'] },
      sleep: [
        realNight,
        { entry_date: '2026-10-02', source: 'manual', time_asleep_in_seconds: 9 * 3600 },
      ],
    });
    expect(val(pref, '2026-10-02', 'sleep_deep')).toBe(1);
  });

  it('adds a night and a nap, with latency from the main sleep', () => {
    const main = nightStages(realNight.stage_events, realNight)!;
    const nap = nightStages([st('deep', '13:00', '13:20'), st('light', '13:20', '13:40')], {
      bedtime: '2026-10-02T13:00:00Z',
      wake_time: '2026-10-02T13:40:00Z',
    })!;
    const both = combineNights([main, nap])!;
    expect(both.deepSeconds).toBe(3600 + 1200);
    expect(both.latencyMinutes).toBe(20);
    expect(sleepEfficiency(main)).toBeLessThanOrEqual(100);
  });
});

describe('best efforts from workouts', () => {
  const run = (date: string, km: number, minutes: number, name = 'Running') => ({
    entry_date: date,
    exercise_name: name,
    duration_minutes: minutes,
    calories_burned: km * 60,
    distance: km,
    exercise_source: `src-${date}-${km}`,
  });

  it('times a race distance from the workout pace, only from workouts that went that far', () => {
    const rows = mergeDaily({
      ...empty,
      paces: ['pace:run:5000', 'pace:run:10000'],
      exerciseEntries: [
        run('2026-10-01', 5, 25), // 5:00 /km: exactly 25:00 for 5K
        run('2026-10-01', 8, 36), // 4:30 /km: 22:30 for 5K (the quickest that day)
        run('2026-10-02', 4, 18), // too short for a 5K
        run('2026-10-03', 12, 66), // 5:30 /km
      ],
    });
    expect(val(rows, '2026-10-01', 'pace:run:5000')).toBe(1350);
    expect(val(rows, '2026-10-02', 'pace:run:5000')).toBeUndefined();
    expect(val(rows, '2026-10-03', 'pace:run:5000')).toBe(1650);
    expect(val(rows, '2026-10-01', 'pace:run:10000')).toBeUndefined(); // nothing reached 10K
    expect(val(rows, '2026-10-03', 'pace:run:10000')).toBe(3300);
  });

  it('counts the right activity, and drops impossible paces', () => {
    const rows = mergeDaily({
      ...empty,
      paces: ['pace:run:1609', 'pace:ride:1609', 'pace:any:1609'],
      exerciseEntries: [
        run('2026-10-01', 3, 15),
        run('2026-10-01', 20, 40, 'Cycling'),
        run('2026-10-02', 5, 5), // a 1:00 /km "run": a data error
      ],
    });
    expect(val(rows, '2026-10-01', 'pace:run:1609')).toBeCloseTo(300 * 1.609, 0);
    expect(val(rows, '2026-10-01', 'pace:ride:1609')).toBeCloseTo(120 * 1.609, 0);
    expect(val(rows, '2026-10-01', 'pace:any:1609')).toBeCloseTo(120 * 1.609, 0);
    expect(val(rows, '2026-10-02', 'pace:run:1609')).toBeUndefined();
  });

  it('records the longest run and ride of a day', () => {
    const rows = mergeDaily({
      ...empty,
      exerciseEntries: [
        run('2026-10-01', 5, 30),
        run('2026-10-01', 12.5, 70),
        run('2026-10-01', 30, 60, 'Cycling'),
      ],
    });
    expect(val(rows, '2026-10-01', 'longest_run')).toBe(12.5);
    expect(val(rows, '2026-10-01', 'longest_ride')).toBe(30);
  });
});
