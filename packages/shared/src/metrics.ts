import { DEFAULT_DISPLAY, formatQuantity, type DisplayPrefs } from './format.js';
import { scoringLabel, type ScoringMode } from './scoring.js';

/**
 * The metrics a challenge can be scored on. Raw values come from SparkyFitness;
 * the API normalises every source into one value per user, day and metric.
 */

export const BUILTIN_METRICS = [
  // Activity
  'steps',
  'distance',
  'active_minutes',
  'active_calories',
  'workouts',
  'sleep',
  'resting_hr',
  // Sleep stages, from the night's stored stages (only nights with real stage data count)
  'sleep_deep',
  'sleep_light',
  'sleep_rem',
  'sleep_awake',
  'sleep_latency',
  'sleep_efficiency',
  // Best efforts, from workouts with a recorded distance
  'longest_run',
  'longest_ride',
  // Health Connect readings that can be competed on (shared with the challenge's people, by choice)
  'hrv',
  'vo2_max',
  'floors',
  // Strength (sets logged by Liftosaur, Hevy or SparkyFitness)
  'lift_volume',
  'lift_sets',
  // Nutrition (food and water logged in SparkyFitness)
  'calorie_adherence',
  'macro_adherence',
  'water_goal',
  'water',
  'calories_in',
  'protein',
  'carbs',
  'fat',
  // Body
  'weight_goal',
  // Fasting
  'fast_hours',
  'fasts_completed',
] as const;

/**
 * Per-exercise strength metrics: `lift_max:squat` (heaviest set), `lift_1rm:bench press` (best
 * estimated 1-rep max, read from the stored `lift_e1rm:` values) and `lift_e1rm:bench press`
 * (% gain in that estimate).
 */
export const LIFT_PREFIXES = ['lift_max:', 'lift_1rm:', 'lift_e1rm:'] as const;
export type LiftPrefix = (typeof LIFT_PREFIXES)[number];

/**
 * Speed races: `pace:run:5000` is the fastest time to cover 5,000 m on a run. One key family,
 * parameterised by activity (run, walk, ride, any) and distance in metres. Each day stores the
 * quickest qualifying workout's time for the race distance (its average pace scaled to it).
 */
export const PACE_PREFIX = 'pace:';
export const PACE_SPORTS = ['run', 'walk', 'ride', 'any'] as const;
export type PaceSport = (typeof PACE_SPORTS)[number];
export const MIN_PACE_METERS = 100;
export const MAX_PACE_METERS = 100_000;
export type PaceMetricKey = `pace:${PaceSport}:${number}`;

/** Common race distances for the picker, in metres. */
export const PACE_PRESETS: { meters: number; label: string }[] = [
  { meters: 402, label: '¼ mile' },
  { meters: 805, label: '½ mile' },
  { meters: 1609, label: '1 mile' },
  { meters: 5000, label: '5K' },
  { meters: 10000, label: '10K' },
  { meters: 21097, label: 'Half marathon' },
  { meters: 42195, label: 'Marathon' },
];

export function paceSpec(key: string): { sport: PaceSport; meters: number } | null {
  const m = /^pace:(run|walk|ride|any):(\d{1,6})$/.exec(key);
  if (!m) return null;
  const meters = Number(m[2]);
  return meters >= MIN_PACE_METERS && meters <= MAX_PACE_METERS
    ? { sport: m[1] as PaceSport, meters }
    : null;
}

export const paceKey = (sport: PaceSport, meters: number): PaceMetricKey =>
  `pace:${sport}:${Math.round(meters)}`;
export const isPaceMetric = (key: string): key is PaceMetricKey => paceSpec(key) != null;

/** "5K", "1 mile", "3.2 km", "2 mi": a race distance in words. */
export function paceDistanceLabel(meters: number): string {
  const preset = PACE_PRESETS.find((p) => p.meters === meters);
  if (preset) return preset.label;
  const miles = meters / 1609.344;
  if (meters >= 1609 && Math.abs(miles - Math.round(miles)) < 0.005 * miles)
    return `${Math.round(miles)} mi`;
  const km = meters / 1000;
  return meters < 1000 ? `${meters} m` : `${Number(km.toFixed(2))} km`;
}

const PACE_SPORT_WORD: Record<PaceSport, string> = {
  run: 'run',
  walk: 'walk',
  ride: 'ride',
  any: 'workout',
};

/**
 * Values stored per day that no challenge is scored on directly: raw weight (only ever used to
 * work out % toward someone's own target, never shown to others) and the person's own goals.
 */
export const HIDDEN_METRICS = [
  'weight',
  'goal_calories',
  'goal_protein',
  'goal_carbs',
  'goal_fat',
  'goal_water',
] as const;

export type BuiltinMetricKey = (typeof BUILTIN_METRICS)[number];

/**
 * Metrics the phone can work out from Health Connect / HealthKit alone, offered when creating a
 * challenge. (Strength, nutrition-goal and fasting metrics need a logging app Gauntlet no longer
 * reads; they stay defined so older challenges still display.) Speed races (`pace:`) also count.
 */
export const LAUNCH_METRICS: readonly BuiltinMetricKey[] = [
  'steps',
  'distance',
  'active_minutes',
  'active_calories',
  'workouts',
  'sleep',
  'sleep_deep',
  'sleep_light',
  'sleep_rem',
  'sleep_awake',
  'sleep_latency',
  'sleep_efficiency',
  'resting_hr',
  'hrv',
  'vo2_max',
  'floors',
  'longest_run',
  'longest_ride',
  'weight_goal',
  'water',
  'calories_in',
];
export type CustomMetricKey = `custom:${string}`;
export type LiftMetricKey = `${LiftPrefix}${string}`;
export type MetricKey = BuiltinMetricKey | CustomMetricKey | LiftMetricKey | PaceMetricKey;

/**
 * How a metric's daily values combine over a period: added up, averaged, or the
 * latest value (for running figures such as "% of my weight target").
 */
export type MetricAggregate = 'sum' | 'avg' | 'last';

export type MetricGroup =
  'activity' | 'sleep' | 'strength' | 'heart' | 'nutrition' | 'body' | 'fasting' | 'custom';

export const METRIC_GROUPS: { key: MetricGroup; label: string }[] = [
  { key: 'activity', label: 'Activity' },
  { key: 'sleep', label: 'Sleep' },
  { key: 'strength', label: 'Strength' },
  { key: 'heart', label: 'Heart' },
  { key: 'nutrition', label: 'Nutrition' },
  { key: 'body', label: 'Body' },
  { key: 'fasting', label: 'Fasting' },
  { key: 'custom', label: 'Custom' },
];

/**
 * How a participant's stored daily values become what they're scored on:
 * - weight_goal: raw weight -> % of their own lose/gain target (needs per-person params).
 * - relative: % change from their own starting value (e.g. estimated 1RM), so a beginner and a
 *   veteran compete on improvement, not on absolute strength.
 */
export type MetricTransform = 'weight_goal' | 'relative';

export interface MetricDef {
  key: MetricKey;
  label: string;
  /** Unit shown after values, e.g. "km". Empty for plain counts. */
  unit: string;
  aggregate: MetricAggregate;
  lowerIsBetter: boolean;
  decimals: number;
  icon: MetricIcon;
  group: MetricGroup;
  /** Ways of winning that make sense; the first is the default. */
  scoring: ScoringMode[];
  /** One line for the picker, e.g. "Scored against each person's own goal". */
  hint?: string;
  /**
   * Plain wording for the ways of winning this metric offers, where the generic ones ("Best daily
   * average") read badly. `pick` is the option in the picker; `title` names the leaderboard stat.
   */
  modes?: Partial<Record<ScoringMode, { pick: string; title: string }>>;
  /** A few words under the name in the picker, e.g. "hours a night, most wins". */
  blurb?: string;
  /**
   * Personal health data (sleep, heart rate...). A challenge on it shows everyone in it each
   * other's values, so creating and joining one says so (see healthShareNote).
   */
  health?: boolean;
  transform?: MetricTransform;
  /** The stored metric the values come from, when it isn't `key` (weight_goal reads weight). */
  source?: string;
}

export type MetricIcon =
  | 'steps'
  | 'distance'
  | 'timer'
  | 'flame'
  | 'dumbbell'
  | 'moon'
  | 'pulse'
  | 'plus'
  | 'drop'
  | 'fork'
  | 'scale'
  | 'hourglass'
  | 'target';

const ALL_MODES: ScoringMode[] = ['total', 'race_to_goal', 'daily_avg', 'best_day', 'streak'];
/** Wording for per-night readings: average over the nights, or the single best night. */
const nightModes = (what: string, best = 'Best single night'): MetricDef['modes'] => ({
  daily_avg: { pick: 'Average per night', title: `Average ${what}` },
  best_day: { pick: best, title: `Best night of ${what}` },
  streak: {
    pick: 'Longest streak of nights',
    title: `${what[0]!.toUpperCase()}${what.slice(1)} streak`,
  },
});
/** Per-night readings: a daily average is the natural score, "total" would only repeat it. */
const NIGHT_MODES: ScoringMode[] = ['daily_avg', 'best_day', 'streak'];
const AVG_MODES: ScoringMode[] = ['total', 'daily_avg', 'best_day', 'streak'];
const OWN_GOAL = "Scored against each person's own goal in SparkyFitness";

function def(
  key: BuiltinMetricKey,
  d: Omit<MetricDef, 'key' | 'lowerIsBetter' | 'decimals' | 'scoring'> &
    Partial<Pick<MetricDef, 'lowerIsBetter' | 'decimals' | 'scoring'>>,
): MetricDef {
  return {
    key,
    lowerIsBetter: false,
    decimals: 0,
    scoring: d.aggregate === 'sum' ? ALL_MODES : AVG_MODES,
    ...d,
  };
}

export const METRICS: Record<BuiltinMetricKey, MetricDef> = {
  steps: def('steps', {
    label: 'Steps',
    unit: '',
    aggregate: 'sum',
    icon: 'steps',
    group: 'activity',
  }),
  distance: def('distance', {
    label: 'Distance',
    unit: 'km',
    aggregate: 'sum',
    decimals: 1,
    icon: 'distance',
    group: 'activity',
  }),
  active_minutes: def('active_minutes', {
    label: 'Active min',
    unit: 'min',
    aggregate: 'sum',
    icon: 'timer',
    group: 'activity',
  }),
  active_calories: def('active_calories', {
    label: 'Calories',
    unit: 'kcal',
    aggregate: 'sum',
    icon: 'flame',
    group: 'activity',
  }),
  workouts: def('workouts', {
    label: 'Workouts',
    unit: '',
    aggregate: 'sum',
    icon: 'dumbbell',
    group: 'activity',
  }),
  sleep: def('sleep', {
    modes: nightModes('sleep'),
    label: 'Sleep',
    unit: 'h',
    aggregate: 'avg',
    decimals: 1,
    icon: 'moon',
    group: 'sleep',
    health: true,
    blurb: 'Hours a night, most wins',
  }),
  resting_hr: def('resting_hr', {
    label: 'Resting HR',
    unit: 'bpm',
    aggregate: 'avg',
    lowerIsBetter: true,
    icon: 'pulse',
    group: 'heart',
    health: true,
    blurb: 'Beats a minute, lowest wins',
  }),
  sleep_deep: def('sleep_deep', {
    modes: nightModes('deep sleep'),
    label: 'Deep sleep',
    unit: 'hm',
    aggregate: 'avg',
    decimals: 1,
    icon: 'moon',
    group: 'sleep',
    scoring: NIGHT_MODES,
    health: true,
    blurb: 'Hours a night, most wins',
    hint: 'Time in deep sleep each night, from your sleep tracker’s stages. Nights without stage data are skipped.',
  }),
  sleep_light: def('sleep_light', {
    modes: nightModes('light sleep'),
    label: 'Light sleep',
    unit: 'hm',
    aggregate: 'avg',
    decimals: 1,
    icon: 'moon',
    group: 'sleep',
    scoring: NIGHT_MODES,
    health: true,
    blurb: 'Hours a night, most wins',
    hint: 'Time in light sleep each night, from your sleep tracker’s stages. Nights without stage data are skipped.',
  }),
  sleep_rem: def('sleep_rem', {
    modes: nightModes('REM sleep'),
    label: 'REM sleep',
    unit: 'hm',
    aggregate: 'avg',
    decimals: 1,
    icon: 'moon',
    group: 'sleep',
    scoring: NIGHT_MODES,
    health: true,
    blurb: 'Hours a night, most wins',
    hint: 'Time in REM (dreaming) sleep each night, from your sleep tracker’s stages. Nights without stage data are skipped.',
  }),
  sleep_awake: def('sleep_awake', {
    modes: nightModes('time awake', 'Fewest minutes, best single night'),
    label: 'Awake in the night',
    unit: 'min',
    aggregate: 'avg',
    lowerIsBetter: true,
    icon: 'moon',
    group: 'sleep',
    scoring: NIGHT_MODES,
    health: true,
    blurb: 'Minutes awake in bed, least wins',
    hint: 'Time spent awake between falling asleep and getting up. Nights without stage data are skipped.',
  }),
  sleep_latency: def('sleep_latency', {
    modes: nightModes('time to fall asleep', 'Fewest minutes, best single night'),
    label: 'Time to fall asleep',
    unit: 'min',
    aggregate: 'avg',
    lowerIsBetter: true,
    icon: 'hourglass',
    group: 'sleep',
    scoring: NIGHT_MODES,
    health: true,
    blurb: 'Minutes to nod off, fewest wins',
    hint: 'Minutes from getting into bed to your first stage of sleep. Only nights where your tracker records being awake before sleep count.',
  }),
  sleep_efficiency: def('sleep_efficiency', {
    modes: nightModes('sleep efficiency'),
    label: 'Sleep efficiency',
    unit: '%',
    aggregate: 'avg',
    icon: 'moon',
    group: 'sleep',
    scoring: NIGHT_MODES,
    health: true,
    blurb: 'Share of bed time asleep, most wins',
    hint: 'Time asleep as a share of time in bed. Nights without stage data are skipped.',
  }),
  longest_run: def('longest_run', {
    label: 'Longest run',
    unit: 'km',
    aggregate: 'avg',
    decimals: 1,
    icon: 'distance',
    group: 'activity',
    scoring: ['best_day'],
    blurb: 'Farthest single run wins',
    hint: 'The distance of your longest run in a day. Needs a run with its distance recorded.',
  }),
  longest_ride: def('longest_ride', {
    label: 'Longest ride',
    unit: 'km',
    aggregate: 'avg',
    decimals: 1,
    icon: 'distance',
    group: 'activity',
    scoring: ['best_day'],
    blurb: 'Farthest single ride wins',
    hint: 'The distance of your longest bike ride in a day. Needs a ride with its distance recorded.',
  }),
  floors: def('floors', {
    label: 'Floors climbed',
    unit: '',
    aggregate: 'sum',
    icon: 'steps',
    group: 'activity',
    health: true,
    blurb: 'Flights of stairs, most wins',
  }),
  hrv: def('hrv', {
    modes: {
      daily_avg: { pick: 'Average day', title: 'Average HRV' },
      best_day: { pick: 'Best single day', title: 'Best HRV day' },
    },
    label: 'Heart rate variability',
    unit: 'ms',
    aggregate: 'avg',
    icon: 'pulse',
    group: 'heart',
    scoring: NIGHT_MODES,
    health: true,
    blurb: 'Milliseconds, highest wins',
    hint: 'Your daily heart rate variability from Health Connect. Higher usually means better recovered.',
  }),
  vo2_max: def('vo2_max', {
    label: 'VO2 max',
    unit: 'ml/kg/min',
    aggregate: 'last',
    decimals: 1,
    icon: 'pulse',
    group: 'heart',
    scoring: ['best_day', 'total'],
    health: true,
    blurb: 'Fitness score, highest wins',
    hint: 'Your VO2 max estimate from Health Connect. It changes slowly, so this suits a long challenge.',
  }),
  lift_volume: def('lift_volume', {
    label: 'Volume lifted',
    unit: 'kg',
    aggregate: 'sum',
    icon: 'dumbbell',
    group: 'strength',
    hint: 'Weight × reps across every working set',
  }),
  lift_sets: def('lift_sets', {
    label: 'Working sets',
    unit: '',
    aggregate: 'sum',
    icon: 'dumbbell',
    group: 'strength',
  }),
  calorie_adherence: def('calorie_adherence', {
    label: 'Calorie goal',
    unit: 'pts',
    aggregate: 'sum',
    icon: 'target',
    group: 'nutrition',
    scoring: ['daily_avg', 'total', 'streak'],
    hint: `${OWN_GOAL}: 100 a day on target, 2 fewer per 1% over or under. Bulking and cutting compete fairly.`,
  }),
  macro_adherence: def('macro_adherence', {
    label: 'Macro goals',
    unit: 'pts',
    aggregate: 'sum',
    icon: 'target',
    group: 'nutrition',
    scoring: ['daily_avg', 'total', 'streak'],
    hint: `${OWN_GOAL}: protein, carbs and fat each scored like calories, then averaged.`,
  }),
  water_goal: def('water_goal', {
    label: 'Water goal',
    unit: '%',
    aggregate: 'sum',
    icon: 'drop',
    group: 'nutrition',
    scoring: ['daily_avg', 'streak', 'total'],
    hint: `${OWN_GOAL}: % of your daily water goal, up to 100.`,
  }),
  water: def('water', {
    label: 'Water',
    unit: 'L',
    aggregate: 'sum',
    decimals: 1,
    icon: 'drop',
    group: 'nutrition',
  }),
  calories_in: def('calories_in', {
    label: 'Calories eaten',
    unit: 'kcal',
    aggregate: 'sum',
    icon: 'fork',
    group: 'nutrition',
  }),
  protein: def('protein', {
    label: 'Protein',
    unit: 'g',
    aggregate: 'sum',
    icon: 'fork',
    group: 'nutrition',
  }),
  carbs: def('carbs', {
    label: 'Carbs',
    unit: 'g',
    aggregate: 'sum',
    icon: 'fork',
    group: 'nutrition',
  }),
  fat: def('fat', { label: 'Fat', unit: 'g', aggregate: 'sum', icon: 'fork', group: 'nutrition' }),
  weight_goal: def('weight_goal', {
    label: 'Weight goal',
    unit: '%',
    aggregate: 'last',
    decimals: 0,
    icon: 'scale',
    group: 'body',
    scoring: ['total', 'race_to_goal'],
    transform: 'weight_goal',
    source: 'weight',
    hint: 'Everyone picks lose or gain and their own target; scored on % of it reached. Weights stay private.',
  }),
  fast_hours: def('fast_hours', {
    label: 'Hours fasted',
    unit: 'h',
    aggregate: 'sum',
    decimals: 1,
    icon: 'hourglass',
    group: 'fasting',
    hint: 'Finished fasts from SparkyFitness’ fasting tracker, counted on the day they end',
  }),
  fasts_completed: def('fasts_completed', {
    label: 'Fasts completed',
    unit: '',
    aggregate: 'sum',
    icon: 'hourglass',
    group: 'fasting',
    hint: 'Fasts that reached their target length',
  }),
};

export function isBuiltinMetric(key: string): key is BuiltinMetricKey {
  return (BUILTIN_METRICS as readonly string[]).includes(key);
}

export function isCustomMetric(key: string): key is CustomMetricKey {
  return key.startsWith('custom:') && key.length > 'custom:'.length;
}

/** The exercise name a lift metric is about, or null. */
export function liftExercise(key: string): { prefix: LiftPrefix; exercise: string } | null {
  for (const prefix of LIFT_PREFIXES) {
    if (key.startsWith(prefix)) {
      const exercise = key.slice(prefix.length);
      if (exercise.length >= 1 && exercise.length <= 60 && exercise === exercise.toLowerCase())
        return { prefix, exercise };
    }
  }
  return null;
}

export function isLiftMetric(key: string): key is LiftMetricKey {
  return liftExercise(key) != null;
}

export function isMetricKey(key: string): key is MetricKey {
  return isBuiltinMetric(key) || isCustomMetric(key) || isLiftMetric(key) || isPaceMetric(key);
}

export interface CustomMetricOptions {
  label: string;
  unit?: string;
  aggregate: MetricAggregate;
  lowerIsBetter: boolean;
}

const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** Resolve a metric definition. Custom metrics carry their options on the challenge. */
export function metricDef(key: MetricKey, custom?: CustomMetricOptions): MetricDef {
  if (isBuiltinMetric(key)) return METRICS[key];
  const pace = paceSpec(key);
  if (pace) {
    const dist = paceDistanceLabel(pace.meters);
    const name = pace.meters === 1609 ? 'mile' : dist; // "Fastest mile", "Fastest 5K"
    return {
      key,
      label: `Fastest ${name}`,
      unit: 'time',
      aggregate: 'avg',
      lowerIsBetter: true,
      decimals: 0,
      icon: 'timer',
      group: 'activity',
      scoring: ['best_day', 'daily_avg'],
      modes: {
        best_day: { pick: 'Best single effort', title: `Fastest ${name}` },
        daily_avg: { pick: 'Average across your efforts', title: `Average ${name} time` },
      },
      blurb: 'Quickest time wins',
      hint: `Time to cover ${dist} at the average pace of a ${PACE_SPORT_WORD[pace.sport]} of at least that distance. It's the workout's average pace scaled to ${dist}, not a timed split. Fastest wins.`,
    };
  }
  const lift = liftExercise(key);
  if (lift?.prefix === 'lift_max:') {
    return {
      key,
      label: `Heaviest ${titleCase(lift.exercise)}`,
      unit: 'kg',
      aggregate: 'avg',
      lowerIsBetter: false,
      decimals: 1,
      icon: 'dumbbell',
      group: 'strength',
      scoring: ['best_day'],
      blurb: 'Heaviest set wins',
      hint: 'The heaviest working set of this exercise in a day. Heaviest wins.',
    };
  }
  if (lift?.prefix === 'lift_1rm:') {
    return {
      key,
      label: `${titleCase(lift.exercise)} est. 1RM`,
      unit: 'kg',
      aggregate: 'avg',
      lowerIsBetter: false,
      decimals: 1,
      icon: 'dumbbell',
      group: 'strength',
      scoring: ['best_day'],
      source: `lift_e1rm:${lift.exercise}`,
      blurb: 'Best estimated 1-rep max wins',
      hint: 'The best one-rep max worked out (Epley) from any working set. Highest wins.',
    };
  }
  if (lift?.prefix === 'lift_e1rm:') {
    return {
      key,
      label: `${titleCase(lift.exercise)} 1RM gain`,
      blurb: 'Gain on your own start, biggest wins',
      unit: '%',
      aggregate: 'last',
      lowerIsBetter: false,
      decimals: 1,
      icon: 'dumbbell',
      group: 'strength',
      scoring: ['best_day', 'total'],
      transform: 'relative',
      hint: 'Estimated one-rep max (Epley) vs your own starting point, so everyone competes on improvement',
    };
  }
  return {
    key,
    label: custom?.label ?? key.slice('custom:'.length),
    unit: custom?.unit ?? '',
    aggregate: custom?.aggregate ?? 'sum',
    lowerIsBetter: custom?.lowerIsBetter ?? false,
    decimals: 1,
    icon: 'plus',
    group: 'custom',
    scoring: (custom?.aggregate ?? 'sum') === 'sum' ? ALL_MODES : AVG_MODES,
  };
}

// ---------- Per-person scoring helpers ----------

/**
 * Closeness to a goal: 100 on target, 2 points off per 1% over or under, never below 0.
 * Null when there's no goal to measure against.
 */
export function adherenceScore(actual: number, goal: number | null | undefined): number | null {
  if (!goal || goal <= 0) return null;
  const offPct = (Math.abs(actual - goal) / goal) * 100;
  return Math.max(0, Math.round((100 - 2 * offPct) * 10) / 10);
}

/** Estimated one-rep max (Epley). Singles count as they are. */
export function epley1rm(weight: number, reps: number): number {
  if (weight <= 0 || reps <= 0) return 0;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export interface WeightGoalParams {
  direction: 'lose' | 'gain';
  /** "percent" of starting weight, or "kg". */
  targetType: 'percent' | 'kg';
  target: number;
}

/**
 * % of a weight target reached on each day with a weigh-in. Starts from the last weigh-in on or
 * before the challenge's first day (or the first one in it). Capped at 100; can go negative when
 * moving the wrong way (floored at -100).
 */
export function weightGoalSeries(
  rows: { date: string; value: number }[],
  params: WeightGoalParams,
  startDate: string,
): { date: string; value: number }[] {
  const sorted = [...rows].filter((r) => r.value > 0).sort((a, b) => a.date.localeCompare(b.date));
  const before = sorted.filter((r) => r.date <= startDate);
  const baseline = (before.at(-1) ?? sorted[0])?.value;
  if (!baseline) return [];
  const targetKg = params.targetType === 'kg' ? params.target : (baseline * params.target) / 100;
  if (!(targetKg > 0)) return [];
  const sign = params.direction === 'lose' ? 1 : -1;
  return sorted
    .filter((r) => r.date >= startDate)
    .map((r) => ({
      date: r.date,
      // "+ 0" turns -0 into 0.
      value: Math.max(-100, Math.min(100, ((sign * (baseline - r.value)) / targetKg) * 100)) + 0,
    }));
}

/** % change from the last value on or before the start (or the first one after it). */
export function relativeSeries(
  rows: { date: string; value: number }[],
  startDate: string,
): { date: string; value: number }[] {
  const sorted = [...rows].filter((r) => r.value > 0).sort((a, b) => a.date.localeCompare(b.date));
  const before = sorted.filter((r) => r.date < startDate);
  const base = (before.at(-1) ?? sorted.find((r) => r.date >= startDate))?.value;
  if (!base) return [];
  return sorted
    .filter((r) => r.date >= startDate)
    .map((r) => ({ date: r.date, value: Math.round((r.value / base - 1) * 1000) / 10 }));
}

/**
 * A metric value as text, in the viewer's units and number format (metric and en-US by default).
 * km, kg and L become mi, lb and fl oz for people who chose imperial.
 */
export function formatMetricValue(
  value: number | null | undefined,
  def: Pick<MetricDef, 'decimals' | 'unit'>,
  withUnit = true,
  prefs: Pick<DisplayPrefs, 'units' | 'locale'> = DEFAULT_DISPLAY,
): string {
  return formatQuantity(value, def.unit, def.decimals, prefs, withUnit);
}

/**
 * Metrics that were already open to challenges before the health note existed (sleep, resting heart
 * rate), so older app versions can still start them without the explicit "share" confirmation.
 */
const SHARED_BEFORE_CONSENT = new Set(['sleep', 'resting_hr']);

/** True when a challenge on this metric shows its people each other's personal health values. */
export function isHealthShared(key: string): boolean {
  return isMetricKey(key) && !!metricDef(key).health;
}

/** True when creating a challenge on it needs the creator's explicit "share" confirmation. */
export function needsHealthConsent(key: string): boolean {
  return isHealthShared(key) && !SHARED_BEFORE_CONSENT.has(key);
}

/** What creating or joining a challenge on a health metric tells the person, in plain words. */
export function healthShareNote(key: string): string | null {
  if (!isHealthShared(key)) return null;
  const label = metricDef(key as MetricKey).label.toLowerCase();
  return `Everyone in this challenge will see each other's ${label}. Nothing else from your health data is shared.`;
}

/** True when everyone joining must pick their own settings first (a weight target). */
export function needsWeightGoal(key: MetricKey): boolean {
  return isMetricKey(key) && metricDef(key).transform === 'weight_goal';
}

/**
 * Which kinds of events explain a metric's score. Workouts, lift sessions and fasts are read from
 * SparkyFitness; "day" is the day's total as Gauntlet stored it. Weight is never listed.
 */
export function eventKindsFor(key: string): ('workout' | 'lift' | 'fast' | 'day')[] {
  if (key === 'weight_goal') return [];
  if (key === 'workouts') return ['workout'];
  if (
    key === 'active_minutes' ||
    key === 'active_calories' ||
    key === 'distance' ||
    key === 'longest_run' ||
    key === 'longest_ride' ||
    isPaceMetric(key)
  )
    return ['workout', 'day'];
  if (key === 'lift_volume' || key === 'lift_sets' || isLiftMetric(key)) return ['lift'];
  if (key === 'fast_hours' || key === 'fasts_completed') return ['fast'];
  return ['day'];
}

/** The picker's wording for a way of winning, specific to the metric ("Average per night"). */
export const scoringPick = (def: MetricDef, mode: ScoringMode): string =>
  def.modes?.[mode]?.pick ?? scoringLabel(mode, def.aggregate);

/** What the leaderboard stat is called for a way of winning ("Average deep sleep", "Fastest 5K"). */
export const metricTitle = (def: MetricDef, mode: ScoringMode): string =>
  def.modes?.[mode]?.title ?? def.label;
