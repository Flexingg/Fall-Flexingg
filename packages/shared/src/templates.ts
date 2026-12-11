/**
 * Ready-made challenges, so starting one is: pick a template, pick friends, start. Every template
 * uses a launch metric and a way of winning that metric allows (checked in templates.test.ts).
 * Goals left out use the builder's suggestion for the metric.
 */
import type { MetricKey } from './metrics.js';
import type { ScoringMode } from './scoring.js';

export type TemplateDuration = '3' | 'weekend' | '7' | '30';

export interface ChallengeTemplate {
  id: string;
  name: string;
  /** One line under the name: how you win. */
  blurb: string;
  metric: MetricKey;
  scoring: ScoringMode;
  duration: TemplateDuration;
}

export const CHALLENGE_TEMPLATES: readonly ChallengeTemplate[] = [
  {
    id: 'step-week',
    name: 'Step Week',
    blurb: 'Most steps in 7 days wins.',
    metric: 'steps',
    scoring: 'total',
    duration: '7',
  },
  {
    id: 'weekend-warrior',
    name: 'Weekend Warrior',
    blurb: 'Most active minutes this weekend wins.',
    metric: 'active_minutes',
    scoring: 'total',
    duration: 'weekend',
  },
  {
    id: 'ten-k-streak',
    name: '10K-a-Day Streak',
    blurb: 'Longest run of 10,000-step days in a week.',
    metric: 'steps',
    scoring: 'streak',
    duration: '7',
  },
  {
    id: 'sleep-week',
    name: 'Sleep Champion',
    blurb: 'Best average sleep over 7 nights.',
    metric: 'sleep',
    scoring: 'daily_avg',
    duration: '7',
  },
  {
    id: 'distance-race',
    name: '100 km Race',
    blurb: 'First to cover 100 km in a month (walk, run or ride).',
    metric: 'distance',
    scoring: 'race_to_goal',
    duration: '30',
  },
];
