/**
 * A challenge as stored in Firestore (`challenges/{id}` and its `scores/{uid}`), and the rules every
 * phone and the Cloud Functions apply to it: when it is running, what its standings are, and which
 * published numbers are believable. Kept free of Firestore types so both sides can use it.
 */
import { addDays, maxDate, minDate, todayIn } from './dates.js';
import { isLiftMetric, paceSpec, type MetricAggregate, type MetricKey } from './metrics.js';
import { computeStandings, type ScoringMode, type ScoringRules, type Standing } from './scoring.js';

/** Days after the end that late numbers (a watch that synced late) still count. */
export const LATE_DAYS = 2;

export type StoredChallengeStatus = 'upcoming' | 'active' | 'completed';

/** The fields of `challenges/{id}` these rules need. */
export interface StoredChallenge {
  members: string[];
  metric: MetricKey | string;
  aggregate: MetricAggregate;
  lowerIsBetter: boolean;
  scoring: ScoringMode;
  goal: number | null;
  startDate: string;
  endDate: string;
  timezone: string;
}

/** `challenges/{id}/scores/{uid}`. */
export interface StoredScore {
  uid: string;
  daily: Record<string, number>;
}

export const challengeToday = (ch: Pick<StoredChallenge, 'timezone'>, now = new Date()) =>
  todayIn(ch.timezone, now);

export function storedChallengeStatus(
  ch: StoredChallenge,
  now = new Date(),
): StoredChallengeStatus {
  const t = challengeToday(ch, now);
  if (t < ch.startDate) return 'upcoming';
  if (t > ch.endDate) return 'completed';
  return 'active';
}

/** Late numbers have stopped counting: the result can be written down for good. */
export function isFinal(ch: StoredChallenge, now = new Date()): boolean {
  return challengeToday(ch, now) > addDays(ch.endDate, LATE_DAYS);
}

export function storedScoringRules(ch: StoredChallenge, now = new Date()): ScoringRules {
  return {
    scoring: ch.scoring,
    aggregate: ch.aggregate,
    lowerIsBetter: ch.lowerIsBetter,
    goal: ch.goal,
    startDate: ch.startDate,
    endDate: ch.endDate,
    asOf: minDate(maxDate(challengeToday(ch, now), ch.startDate), ch.endDate),
  };
}

export const scoreSeries = (scores: readonly StoredScore[]) =>
  scores.map((s) => ({
    userId: s.uid,
    days: Object.entries(s.daily).map(([date, value]) => ({ date, value })),
  }));

/** Standings for everyone in it (members who haven't published yet are ranked with no data). */
export function storedStandings(
  ch: StoredChallenge,
  scores: readonly StoredScore[],
  now = new Date(),
): Standing[] {
  const series = scoreSeries(scores.filter((s) => ch.members.includes(s.uid)));
  for (const m of ch.members)
    if (!series.some((s) => s.userId === m)) series.push({ userId: m, days: [] });
  return computeStandings(storedScoringRules(ch, now), series);
}

/** The one person in first place with a score, or null (nobody yet, or a tie for first). */
export function soleLeader(standings: readonly Standing[]): string | null {
  const first = standings.filter((s) => s.rank === 1 && s.score != null);
  return first.length === 1 ? first[0]!.userId : null;
}

/**
 * The most a day can believably hold, per metric (the units challenges are scored in). A phone
 * publishes its own numbers, so anything past these is a broken sensor or a tampered client.
 */
const DAILY_LIMITS: Record<string, number> = {
  steps: 150_000,
  distance: 400,
  active_minutes: 1440,
  active_calories: 15_000,
  workouts: 30,
  sleep: 24,
  sleep_deep: 24,
  sleep_light: 24,
  sleep_rem: 24,
  sleep_awake: 1440,
  sleep_latency: 1440,
  sleep_efficiency: 100,
  resting_hr: 250,
  hrv: 500,
  vo2_max: 100,
  floors: 1000,
  longest_run: 400,
  longest_ride: 1000,
  weight_goal: 1000,
  water: 30,
  calories_in: 30_000,
};

/** The highest believable value for a day, or null when there's no fixed limit. */
export function dailyLimit(metric: string): number | null {
  if (metric in DAILY_LIMITS) return DAILY_LIMITS[metric]!;
  // A race time: at most a day.
  if (paceSpec(metric)) return 86_400;
  if (isLiftMetric(metric)) return 2_000;
  return null;
}

/**
 * Keep the believable days: real dates, finite numbers, not negative, within the metric's limit.
 * Returns the cleaned map and how many days were dropped.
 */
export function sanitizeDaily(
  metric: string,
  daily: Record<string, unknown>,
): { daily: Record<string, number>; dropped: number } {
  const limit = dailyLimit(metric);
  const out: Record<string, number> = {};
  let dropped = 0;
  for (const [date, v] of Object.entries(daily ?? {})) {
    const ok =
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      typeof v === 'number' &&
      Number.isFinite(v) &&
      v >= 0 &&
      (limit == null || v <= limit);
    if (ok) out[date] = v;
    else dropped++;
  }
  return { daily: out, dropped };
}
