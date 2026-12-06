/**
 * On-device Liftosaur strength connector (Phase 2).
 *
 * Parses Liftosaur workout history (JSON export or CSV rows) entirely on-device into
 * `LocalHealthStore` metrics (`lift_volume`, `lift_sets`, `lift_max:*`, `lift_1rm:*`, `lift_e1rm:*`),
 * excluding warm-up sets and normalizing lb -> kg.
 */
import { epley1rm } from '@gauntlet/shared';
import type { LocalMetricEntry, LocalWorkoutEvent } from '../localHealth/store';
import type { StrengthMapResult } from './hevy';

export const LIFTOSAUR_SOURCE = 'liftosaur';
const KG_PER_LB = 0.45359237;

export interface LiftosaurSet {
  isWarmup?: boolean;
  isCompleted?: boolean;
  completedReps?: number | null;
  reps?: number | null;
  completedWeight?: { value?: number | null; unit?: string | null } | number | null;
  weight?: { value?: number | null; unit?: string | null } | number | null;
}

export interface LiftosaurEntry {
  exercise?: { id?: string | null; name?: string | null } | string | null;
  sets?: readonly LiftosaurSet[] | null;
}

export interface LiftosaurWorkout {
  id?: string | number | null;
  name?: string | null;
  /** Epoch ms or ISO timestamp. */
  timestamp?: number | string | null;
  date?: string | null;
  entries?: readonly LiftosaurEntry[] | null;
}

const normExercise = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

function weightToKg(
  w: { value?: number | null; unit?: string | null } | number | null | undefined,
  defaultUnit: 'kg' | 'lb' = 'kg',
): number {
  if (typeof w === 'number') {
    if (!Number.isFinite(w) || w <= 0) return 0;
    return defaultUnit === 'lb' ? w * KG_PER_LB : w;
  }
  if (!w || typeof w.value !== 'number' || !Number.isFinite(w.value) || w.value <= 0) return 0;
  const u = (w.unit ?? defaultUnit).toLowerCase();
  return u === 'lb' || u === 'lbs' ? w.value * KG_PER_LB : w.value;
}

function workoutDate(w: LiftosaurWorkout, dateOf: (ms: number) => string): string | null {
  if (typeof w.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(w.date)) return w.date.slice(0, 10);
  if (typeof w.timestamp === 'number' && Number.isFinite(w.timestamp)) return dateOf(w.timestamp);
  if (typeof w.timestamp === 'string') {
    if (/^\d{4}-\d{2}-\d{2}/.test(w.timestamp)) return w.timestamp.slice(0, 10);
    const ms = Date.parse(w.timestamp);
    if (Number.isFinite(ms)) return dateOf(ms);
  }
  return null;
}

export function mapLiftosaurWorkoutsToLocal(
  workouts: readonly LiftosaurWorkout[],
  opts: { defaultUnit?: 'kg' | 'lb'; dateOf?: (ms: number) => string; nowMs?: number } = {},
): StrengthMapResult {
  const now = opts.nowMs ?? Date.now();
  const defaultUnit = opts.defaultUnit ?? 'kg';
  const dateOf = opts.dateOf ?? ((ms: number) => new Date(ms).toISOString().slice(0, 10));

  const dayVolume = new Map<string, number>();
  const daySets = new Map<string, number>();
  const dayLiftMax = new Map<string, number>();
  const dayLiftE1rm = new Map<string, number>();
  const events: LocalWorkoutEvent[] = [];

  workouts.forEach((w, idx) => {
    const date = workoutDate(w, dateOf);
    if (!date) return;

    let wVolume = 0;
    let wSets = 0;

    for (const entry of w.entries ?? []) {
      const rawName =
        typeof entry.exercise === 'string'
          ? entry.exercise
          : entry.exercise?.name ?? entry.exercise?.id ?? '';
      const exKey = normExercise(rawName);
      if (!exKey) continue;

      for (const s of entry.sets ?? []) {
        if (s.isWarmup) continue;
        if (s.isCompleted === false) continue;
        const reps = s.completedReps ?? s.reps ?? 0;
        if (typeof reps !== 'number' || !Number.isFinite(reps) || reps <= 0) continue;
        const kg = weightToKg(s.completedWeight ?? s.weight, defaultUnit);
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
      events.push({
        id: `liftosaur:${w.id ?? `${date}-${idx}`}`,
        date,
        label: (w.name?.trim() || 'Liftosaur session') + ` · ${wSets} sets`,
        sport: 'strength',
        source: LIFTOSAUR_SOURCE,
      });
    }
  });

  const metrics: LocalMetricEntry[] = [];
  const push = (date: string, metric: string, value: number) => {
    metrics.push({
      date,
      metric,
      value: Number(value.toFixed(2)),
      source: LIFTOSAUR_SOURCE,
      updatedAt: now,
    });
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
