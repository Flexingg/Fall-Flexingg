/**
 * Pure mapper from Salt's Firestore documents (`users/{uid}/apps/salt/...`, documented in
 * `nibl/docs/cor925.md`) to Gauntlet's on-device LocalMetricEntry rows.
 *
 * Uses `@gauntlet/shared`'s `adherenceScore` so calorie and macro adherence match Gauntlet's
 * scoring rules identically without requiring SparkyFitness.
 */
import { adherenceScore } from '@gauntlet/shared';
import type { LocalMetricEntry } from './store';

const SALT_SOURCE = 'salt';
const ML_PER_OZ = 29.5735;
const KG_PER_LB = 0.45359237;

export interface SaltGoals {
  target_calories?: number | null;
  target_protein?: number | null;
  target_carbs?: number | null;
  target_fat?: number | null;
  target_water_oz?: number | null;
  target_water_ml?: number | null;
}

export interface SaltFoodEntry {
  entryDate: string;
  calories?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
  deleted?: boolean;
}

export interface SaltWaterEntry {
  entryDate: string;
  waterMl?: number | null;
  deleted?: boolean;
}

export interface SaltWeightEntry {
  entryDate: string;
  weight?: number | null;
  unit?: string | null;
  deleted?: boolean;
}

export interface SaltFastEntry {
  startTime: number;
  endTime?: number | null;
  status?: string | null;
  deleted?: boolean;
}

export interface SaltSnapshot {
  goals?: SaltGoals | null;
  entries?: readonly SaltFoodEntry[];
  water?: readonly SaltWaterEntry[];
  weight?: readonly SaltWeightEntry[];
  fasts?: readonly SaltFastEntry[];
  /** Turns an epoch ms timestamp into a local YYYY-MM-DD date string. */
  dateOf?: (epochMs: number) => string;
  nowMs?: number;
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function mapSaltToLocalMetrics(snapshot: SaltSnapshot): LocalMetricEntry[] {
  const now = snapshot.nowMs ?? Date.now();
  const dateOf = snapshot.dateOf ?? utcDate;
  const out: LocalMetricEntry[] = [];
  const push = (date: string, metric: string, value: number) => {
    out.push({ date, metric, value: Number(value.toFixed(2)), source: SALT_SOURCE, updatedAt: now });
  };

  const goals = snapshot.goals ?? {};
  const goalCal = num(goals.target_calories);
  const goalPro = num(goals.target_protein);
  const goalCarbs = num(goals.target_carbs);
  const goalFat = num(goals.target_fat);
  const goalWaterMl =
    num(goals.target_water_ml) ??
    (num(goals.target_water_oz) != null ? num(goals.target_water_oz)! * ML_PER_OZ : null);

  // 1. Nutrition (sum food entries per day + compute adherence vs Salt goals)
  const foodByDay = new Map<string, { cal: number; pro: number; carbs: number; fat: number }>();
  for (const e of snapshot.entries ?? []) {
    if (e.deleted || !e.entryDate) continue;
    const acc = foodByDay.get(e.entryDate) ?? { cal: 0, pro: 0, carbs: 0, fat: 0 };
    acc.cal += num(e.calories) ?? 0;
    acc.pro += num(e.protein) ?? 0;
    acc.carbs += num(e.carbs) ?? 0;
    acc.fat += num(e.fat) ?? 0;
    foodByDay.set(e.entryDate, acc);
  }
  for (const [date, d] of foodByDay) {
    if (d.cal > 0) push(date, 'calories_in', d.cal);
    if (d.pro > 0) push(date, 'protein', d.pro);
    if (d.carbs > 0) push(date, 'carbs', d.carbs);
    if (d.fat > 0) push(date, 'fat', d.fat);

    const calScore = d.cal > 0 ? adherenceScore(d.cal, goalCal) : null;
    if (calScore != null) push(date, 'calorie_adherence', calScore);

    const macroScores = [
      adherenceScore(d.pro, goalPro),
      adherenceScore(d.carbs, goalCarbs),
      adherenceScore(d.fat, goalFat),
    ].filter((x): x is number => x != null);
    if (macroScores.length > 0 && d.cal > 0) {
      const avg = macroScores.reduce((s, v) => s + v, 0) / macroScores.length;
      push(date, 'macro_adherence', avg);
    }
  }

  // 2. Water (sum ml per day + capped % toward water goal)
  const waterByDay = new Map<string, number>();
  for (const w of snapshot.water ?? []) {
    if (w.deleted || !w.entryDate) continue;
    const ml = num(w.waterMl);
    if (ml != null && ml > 0) waterByDay.set(w.entryDate, (waterByDay.get(w.entryDate) ?? 0) + ml);
  }
  for (const [date, ml] of waterByDay) {
    push(date, 'water', ml);
    if (goalWaterMl != null && goalWaterMl > 0) {
      push(date, 'water_goal', Math.min(100, (ml / goalWaterMl) * 100));
    }
  }

  // 3. Weight (stored locally in kg; NEVER leaves the device raw)
  for (const w of snapshot.weight ?? []) {
    if (w.deleted || !w.entryDate) continue;
    const raw = num(w.weight);
    if (raw == null || raw <= 0) continue;
    const unit = (w.unit ?? 'kg').toLowerCase();
    const kg = unit === 'lb' || unit === 'lbs' ? raw * KG_PER_LB : raw;
    push(w.entryDate, 'weight', kg);
  }

  // 4. Fasts (completed fasts attributed to the day they ended)
  const fastHoursByDay = new Map<string, number>();
  const fastCountByDay = new Map<string, number>();
  for (const f of snapshot.fasts ?? []) {
    if (f.deleted) continue;
    const start = num(f.startTime);
    const end = num(f.endTime);
    if (start == null || end == null || end <= start) continue;
    if (f.status && f.status.toLowerCase() === 'cancelled') continue;
    const hours = (end - start) / 3_600_000;
    const day = dateOf(end);
    fastHoursByDay.set(day, (fastHoursByDay.get(day) ?? 0) + hours);
    fastCountByDay.set(day, (fastCountByDay.get(day) ?? 0) + 1);
  }
  for (const [date, hours] of fastHoursByDay) push(date, 'fast_hours', hours);
  for (const [date, count] of fastCountByDay) push(date, 'fasts_completed', count);

  return out;
}
