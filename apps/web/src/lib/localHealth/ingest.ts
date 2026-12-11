/**
 * Health Connect / HealthKit records (as built by lib/health.ts and lib/healthRecords.ts) into the
 * on-device store's daily values and workout sessions. This is the phone-side replacement for what
 * a server used to work out: units are the ones the metric catalog uses (distance in km, sleep in
 * hours, water in litres).
 */
import { healthMetricOfCategory, sportOf } from '@gauntlet/shared';
import type { HcRecord } from '../healthRecords';
import type { LocalMetricEntry, LocalWorkoutEvent } from './store';

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const dateOf = (r: HcRecord): string | null => {
  const d = str(r.entry_date) ?? str(r.date);
  return d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null;
};

/** Record type → stored metric and how to scale its value. */
const DIRECT: Record<string, { metric: string; scale?: number }> = {
  step: { metric: 'steps' },
  steps: { metric: 'steps' },
  distance: { metric: 'distance', scale: 1 / 1000 },
  'Active Calories': { metric: 'active_calories' },
  active_calories: { metric: 'active_calories' },
  resting_heart_rate: { metric: 'resting_hr' },
  HRV: { metric: 'hrv' },
  vo2_max: { metric: 'vo2_max' },
  floors_climbed: { metric: 'floors' },
  weight: { metric: 'weight' },
  water: { metric: 'water', scale: 1 / 1000 },
  dietary_energy: { metric: 'calories_in' },
};

export interface IngestResult {
  metrics: LocalMetricEntry[];
  workouts: LocalWorkoutEvent[];
  /** Nights that came in (local day each ended on). */
  sleepDates: string[];
}

export function recordsToLocal(records: readonly HcRecord[], now = Date.now()): IngestResult {
  const metrics: LocalMetricEntry[] = [];
  const workouts: LocalWorkoutEvent[] = [];
  const sleepDates: string[] = [];
  const add = (date: string, metric: string, value: number, source: string) => {
    if (Number.isFinite(value)) metrics.push({ date, metric, value, source, updatedAt: now });
  };

  for (const r of records) {
    const date = dateOf(r);
    if (!date) continue;
    const source = str(r.source) ?? 'Health';

    if (r.type === 'SleepSession') {
      const deep = num(r.deep_sleep_seconds) ?? 0;
      const light = num(r.light_sleep_seconds) ?? 0;
      const rem = num(r.rem_sleep_seconds) ?? 0;
      const awake = num(r.awake_sleep_seconds) ?? 0;
      const inBed = num(r.duration_in_seconds) ?? 0;
      const asleepTotal = num(r.time_asleep_in_seconds) ?? 0;
      const staged = deep + light + rem;
      const asleep =
        staged > 0
          ? staged
          : inBed > 0 && asleepTotal > 0
            ? Math.min(asleepTotal, inBed)
            : asleepTotal || inBed;
      if (asleep <= 0) continue;
      sleepDates.push(date);
      add(date, 'sleep', round(asleep / 3600), source);
      // Only nights with real stage data (deep or REM recorded) say anything about stages.
      if (deep + rem > 0) {
        add(date, 'sleep_deep', round(deep / 3600), source);
        add(date, 'sleep_light', round(light / 3600), source);
        add(date, 'sleep_rem', round(rem / 3600), source);
        add(date, 'sleep_awake', round(awake / 60), source);
        if (inBed > 0)
          add(date, 'sleep_efficiency', round(Math.min(100, (asleep / inBed) * 100), 1), source);
      }
      continue;
    }

    if (r.type === 'ExerciseSession') {
      const start = str(r.startTime) ?? str(r.timestamp);
      const end = str(r.endTime);
      let minutes = num(r.duration);
      // The plugin's duration is in seconds; fall back to the start/end span.
      if (minutes != null) minutes = minutes / 60;
      if ((minutes == null || minutes <= 0) && start && end)
        minutes = (Date.parse(end) - Date.parse(start)) / 60_000;
      const activityType = str(r.activityType) ?? 'workout';
      const label = str(r.title) ?? activityType;
      // Sessions longer than a day are stuck timers, not workouts.
      if (minutes != null && minutes > 24 * 60) continue;
      workouts.push({
        id: str(r.source_id) ?? `${source}-${start ?? date}`,
        date,
        label,
        activityType,
        sport: sportOf(`${activityType} ${label}`, 'cardio'),
        startTime: start ?? undefined,
        endTime: end ?? undefined,
        durationMin: minutes != null && minutes > 0 ? round(minutes, 1) : undefined,
        distanceMeters: (num(r.distance) ?? 0) > 0 ? round(num(r.distance)! * 1000, 0) : undefined,
        calories: (num(r.caloriesBurned) ?? 0) > 0 ? round(num(r.caloriesBurned)!, 0) : undefined,
        source,
      });
      continue;
    }

    const value = num(r.value);
    if (value == null) continue;
    const direct = DIRECT[r.type];
    if (direct) {
      add(date, direct.metric, round(value * (direct.scale ?? 1), 4), source);
      continue;
    }
    // Everything else the day screen and Trends can show (heart rate min/max/avg, SpO2...).
    const health = healthMetricOfCategory(r.type.toLowerCase());
    if (health) add(date, health, round(value, 4), source);
  }
  return { metrics, workouts, sleepDates };
}

/** The sleep metrics a deleted night takes with it. */
export const SLEEP_METRICS = [
  'sleep',
  'sleep_deep',
  'sleep_light',
  'sleep_rem',
  'sleep_awake',
  'sleep_efficiency',
  'sleep_latency',
] as const;
