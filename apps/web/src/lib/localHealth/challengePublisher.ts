/**
 * Privacy-preserving challenge score publisher.
 *
 * Given a user's on-device MetricRow[] and a single joined challenge, extracts ONLY the
 * derived `daily: Record<YYYY-MM-DD, number>` map for that challenge's metric and date window.
 *
 * - Raw health streams and unjoined metrics are NEVER emitted.
 * - For `weight_goal`, raw weight stays on-device: only `% of personal target reached` is emitted
 *   via `@gauntlet/shared`'s `weightGoalSeries`.
 */
import {
  metricDef,
  weightGoalSeries,
  type MetricKey,
  type MetricRow,
  type WeightGoalParams,
} from '@gauntlet/shared';

export interface ChallengeScoreSpec {
  metric: MetricKey;
  startDate: string;
  endDate: string;
  /** Local-only personal target for `weight_goal` challenges (never uploaded). */
  weightGoal?: WeightGoalParams | null;
}

export function extractChallengeDailyScores(
  rows: readonly MetricRow[],
  spec: ChallengeScoreSpec,
): Record<string, number> {
  const def = metricDef(spec.metric);
  const sourceMetric = def.source ?? spec.metric;
  const daily: Record<string, number> = {};

  if (def.transform === 'weight_goal') {
    if (!spec.weightGoal) return daily;
    const weightRows = rows
      .filter(
        (r) => r.metric === sourceMetric && r.date <= spec.endDate && Number.isFinite(r.value),
      )
      .map((r) => ({ date: r.date, value: r.value }));
    const series = weightGoalSeries(weightRows, spec.weightGoal, spec.startDate);
    for (const pt of series) {
      if (pt.date >= spec.startDate && pt.date <= spec.endDate && Number.isFinite(pt.value)) {
        daily[pt.date] = Number(pt.value.toFixed(2));
      }
    }
    return daily;
  }

  for (const row of rows) {
    if (row.metric !== sourceMetric) continue;
    if (row.date < spec.startDate || row.date > spec.endDate) continue;
    if (!Number.isFinite(row.value)) continue;
    daily[row.date] = Number(row.value.toFixed(4));
  }

  return daily;
}
