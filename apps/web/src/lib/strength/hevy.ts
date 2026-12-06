/**
 * On-device Hevy strength connector (Phase 2).
 *
 * The user's Hevy API key stays strictly in device Keystore/Keychain (`@aparajita/capacitor-secure-storage`)
 * and is never sent to any Cor925 server. Requests go directly from the phone to Hevy's API,
 * and derived strength metrics (`lift_volume`, `lift_sets`, `lift_max:*`, `lift_1rm:*`, `lift_e1rm:*`)
 * are stored only in `LocalHealthStore`.
 */
import { epley1rm } from '@gauntlet/shared';
import type { LocalMetricEntry, LocalWorkoutEvent } from '../localHealth/store';

export const HEVY_SOURCE = 'hevy';
const HEVY_API_BASE = 'https://api.hevyapp.com/v1';

export interface HevySet {
  type?: string | null; // 'normal' | 'warmup' | 'failure' | 'dropset'
  weight_kg?: number | null;
  reps?: number | null;
}

export interface HevyExercise {
  title?: string | null;
  sets?: readonly HevySet[] | null;
}

export interface HevyWorkout {
  id: string;
  title?: string | null;
  start_time: string;
  end_time?: string | null;
  exercises?: readonly HevyExercise[] | null;
}

const normExercise = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const isWarmup = (type: string | null | undefined) => /warm/i.test(type ?? '');

export interface StrengthMapResult {
  metrics: LocalMetricEntry[];
  events: LocalWorkoutEvent[];
}

export function mapHevyWorkoutsToLocal(
  workouts: readonly HevyWorkout[],
  opts: { dateOf?: (iso: string) => string; nowMs?: number } = {},
): StrengthMapResult {
  const now = opts.nowMs ?? Date.now();
  const dateOf = opts.dateOf ?? ((iso: string) => iso.slice(0, 10));

  const dayVolume = new Map<string, number>();
  const daySets = new Map<string, number>();
  const dayLiftMax = new Map<string, number>();
  const dayLiftE1rm = new Map<string, number>();
  const events: LocalWorkoutEvent[] = [];

  for (const w of workouts) {
    if (!w.start_time) continue;
    const date = dateOf(w.start_time);
    let wVolume = 0;
    let wSets = 0;

    for (const ex of w.exercises ?? []) {
      const exKey = normExercise(ex.title ?? '');
      if (!exKey) continue;
      for (const s of ex.sets ?? []) {
        if (isWarmup(s.type)) continue;
        const reps = typeof s.reps === 'number' && Number.isFinite(s.reps) ? s.reps : 0;
        const kg = typeof s.weight_kg === 'number' && Number.isFinite(s.weight_kg) ? s.weight_kg : 0;
        if (reps <= 0) continue;
        wSets += 1;
        wVolume += kg * reps;
        if (kg > 0) {
          const maxK = `${date}|lift_max:${exKey}`;
          dayLiftMax.set(maxK, Math.max(dayLiftMax.get(maxK) ?? 0, kg));
          const est = epley1rm(kg, reps);
          if (est != null) {
            const e1K = `${date}|${exKey}`;
            dayLiftE1rm.set(e1K, Math.max(dayLiftE1rm.get(e1K) ?? 0, est));
          }
        }
      }
    }

    if (wSets > 0) {
      dayVolume.set(date, (dayVolume.get(date) ?? 0) + wVolume);
      daySets.set(date, (daySets.get(date) ?? 0) + wSets);
      const startMs = Date.parse(w.start_time);
      const endMs = w.end_time ? Date.parse(w.end_time) : Number.NaN;
      const durationMin =
        Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
          ? Math.round((endMs - startMs) / 60_000)
          : undefined;
      events.push({
        id: `hevy:${w.id}`,
        date,
        label: (w.title?.trim() || 'Strength workout') + ` · ${wSets} sets`,
        sport: 'strength',
        durationMin,
        source: HEVY_SOURCE,
      });
    }
  }

  const metrics: LocalMetricEntry[] = [];
  const push = (date: string, metric: string, value: number) => {
    metrics.push({ date, metric, value: Number(value.toFixed(2)), source: HEVY_SOURCE, updatedAt: now });
  };

  for (const [date, vol] of dayVolume) push(date, 'lift_volume', vol);
  for (const [date, sets] of daySets) push(date, 'lift_sets', sets);
  for (const [k, kg] of dayLiftMax) {
    const [date, metric] = k.split('|');
    if (date && metric) push(date, metric, kg);
  }
  for (const [k, est] of dayLiftE1rm) {
    const [date, exKey] = k.split('|');
    if (date && exKey) {
      push(date, `lift_1rm:${exKey}`, est);
      push(date, `lift_e1rm:${exKey}`, est);
    }
  }

  return { metrics, events };
}

/**
 * Fetch recent workouts directly from Hevy on-device. Accepts a custom `fetcher` for tests.
 */
export async function fetchHevyWorkouts(
  apiKey: string,
  opts: { page?: number; pageSize?: number; fetcher?: typeof fetch } = {},
): Promise<{ workouts: HevyWorkout[]; pageCount: number }> {
  const fetcher = opts.fetcher ?? fetch;
  const page = opts.page ?? 1;
  const pageSize = Math.min(10, Math.max(1, opts.pageSize ?? 10));
  const res = await fetcher(`${HEVY_API_BASE}/workouts?page=${page}&pageSize=${pageSize}`, {
    headers: { 'api-key': apiKey, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Hevy API error (${res.status})`);
  const body = (await res.json()) as { workouts?: HevyWorkout[]; page_count?: number };
  return {
    workouts: body.workouts ?? [],
    pageCount: body.page_count ?? 1,
  };
}
