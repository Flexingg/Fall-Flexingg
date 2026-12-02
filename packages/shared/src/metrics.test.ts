import { describe, expect, it } from 'vitest';
import { formatQuantity, formatRaceTime, raceTimeSeconds } from './format.js';
import {
  adherenceScore,
  epley1rm,
  healthShareNote,
  isMetricKey,
  metricDef,
  metricTitle,
  needsHealthConsent,
  paceDistanceLabel,
  paceKey,
  paceSpec,
  relativeSeries,
  scoringPick,
  weightGoalSeries,
} from './metrics.js';
import { computeStandings } from './scoring.js';

describe('adherenceScore', () => {
  it('scores closeness to each person’s own goal, so bulking and cutting compete fairly', () => {
    expect(adherenceScore(3200, 3200)).toBe(100); // bulker on target
    expect(adherenceScore(1800, 1800)).toBe(100); // cutter on target
    expect(adherenceScore(2200, 2000)).toBe(80); // 10% over
    expect(adherenceScore(1800, 2000)).toBe(80); // 10% under
    expect(adherenceScore(3000, 2000)).toBe(0); // 50% over: floor
    expect(adherenceScore(2000, 0)).toBeNull();
    expect(adherenceScore(2000, null)).toBeNull();
  });
});

describe('weightGoalSeries', () => {
  const rows = [
    { date: '2026-09-28', value: 90 },
    { date: '2026-10-01', value: 89 },
    { date: '2026-10-05', value: 87.3 },
    { date: '2026-10-09', value: 85 },
  ];
  it('measures progress toward a loss target from the last weigh-in before the start', () => {
    const s = weightGoalSeries(
      rows,
      { direction: 'lose', targetType: 'kg', target: 4.5 },
      '2026-09-30',
    );
    expect(s.map((r) => [r.date, Math.round(r.value)])).toEqual([
      ['2026-10-01', 22],
      ['2026-10-05', 60],
      ['2026-10-09', 100], // 5 kg lost of 4.5: capped
    ]);
  });

  it('handles gain targets in percent, and going the wrong way', () => {
    const s = weightGoalSeries(
      [
        { date: '2026-10-01', value: 60 },
        { date: '2026-10-08', value: 61.5 },
        { date: '2026-10-15', value: 59.4 },
      ],
      { direction: 'gain', targetType: 'percent', target: 5 },
      '2026-10-01',
    );
    expect(s.map((r) => Math.round(r.value))).toEqual([0, 50, -20]);
  });

  it('is empty without any weigh-in', () => {
    expect(
      weightGoalSeries([], { direction: 'lose', targetType: 'kg', target: 3 }, '2026-10-01'),
    ).toEqual([]);
  });
});

describe('strength helpers', () => {
  it('estimates a one-rep max with Epley', () => {
    expect(epley1rm(100, 1)).toBe(100);
    expect(epley1rm(100, 5)).toBeCloseTo(116.67, 1);
    expect(epley1rm(0, 5)).toBe(0);
  });

  it('turns e1RM into % gain from each person’s own start', () => {
    const s = relativeSeries(
      [
        { date: '2026-09-20', value: 100 },
        { date: '2026-10-03', value: 105 },
        { date: '2026-10-10', value: 110 },
      ],
      '2026-10-01',
    );
    expect(s).toEqual([
      { date: '2026-10-03', value: 5 },
      { date: '2026-10-10', value: 10 },
    ]);
  });

  it('names per-exercise metrics and only takes lower-case keys', () => {
    expect(isMetricKey('lift_max:bench press')).toBe(true);
    expect(isMetricKey('lift_max:Bench')).toBe(false);
    expect(isMetricKey('lift_max:')).toBe(false);
    expect(isMetricKey('weight')).toBe(false); // raw weight is never a challenge metric
    expect(metricDef('lift_max:bench press').label).toBe('Heaviest Bench Press');
    expect(metricDef('lift_e1rm:squat')).toMatchObject({ unit: '%', transform: 'relative' });
    expect(metricDef('weight_goal')).toMatchObject({ source: 'weight', aggregate: 'last' });
  });
});

describe('speed races and best efforts', () => {
  it('parses race keys and times a distance from a workout pace', () => {
    expect(paceSpec('pace:run:5000')).toEqual({ sport: 'run', meters: 5000 });
    expect(paceSpec('pace:swim:5000')).toBeNull();
    expect(paceSpec('pace:run:50')).toBeNull();
    expect(isMetricKey('pace:ride:1609')).toBe(true);
    expect(paceKey('walk', 804.67)).toBe('pace:walk:805');
    // 8 km in 36 min is 4:30 /km: 22:30 for 5 km. Shorter than the race does not count.
    expect(raceTimeSeconds(8000, 2160, 5000)).toBe(1350);
    expect(raceTimeSeconds(4000, 1200, 5000)).toBeNull();
    expect(raceTimeSeconds(4960, 1500, 5000)).not.toBeNull(); // GPS drift under 1%
    expect(formatRaceTime(1350)).toBe('22:30');
    expect(formatRaceTime(3905)).toBe('1:05:05');
    expect(formatQuantity(1350, 'time', 0)).toBe('22:30');
  });

  it('ranks lower times first, for the best effort and for the average', () => {
    const def = metricDef('pace:run:5000');
    expect(def).toMatchObject({ lowerIsBetter: true, label: 'Fastest 5K', unit: 'time' });
    expect(paceDistanceLabel(1609)).toBe('1 mile');
    expect(paceDistanceLabel(8047)).toBe('5 mi');
    expect(paceDistanceLabel(3000)).toBe('3 km');
    const rules = {
      aggregate: 'avg' as const,
      lowerIsBetter: true,
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      asOf: '2026-10-03',
    };
    const people = [
      // Maya: one great day and two slow ones. Dre: steady.
      {
        userId: 'maya',
        days: [
          { date: '2026-10-01', value: 1300 },
          { date: '2026-10-02', value: 1700 },
          { date: '2026-10-03', value: 1800 },
        ],
      },
      {
        userId: 'dre',
        days: [
          { date: '2026-10-01', value: 1500 },
          { date: '2026-10-02', value: 1450 },
        ],
      },
    ];
    const best = computeStandings({ ...rules, scoring: 'best_day' }, people);
    expect(best.map((s) => [s.userId, s.score])).toEqual([
      ['maya', 1300],
      ['dre', 1450],
    ]);
    const avg = computeStandings({ ...rules, scoring: 'daily_avg' }, people);
    expect(avg.map((s) => s.userId)).toEqual(['dre', 'maya']);
    expect(avg[0]!.score).toBe(1475);
    expect(scoringPick(def, 'best_day')).toBe('Best single effort');
    expect(metricTitle(def, 'daily_avg')).toBe('Average 5K time');
  });
});

describe('sleep and heart competitions', () => {
  it('offers average or best night, with lowest-wins where that is better', () => {
    const deep = metricDef('sleep_deep');
    expect(deep).toMatchObject({ group: 'sleep', lowerIsBetter: false, health: true });
    expect(scoringPick(deep, 'daily_avg')).toBe('Average per night');
    expect(scoringPick(deep, 'best_day')).toBe('Best single night');
    expect(metricTitle(deep, 'daily_avg')).toBe('Average deep sleep');
    expect(metricDef('sleep_latency').lowerIsBetter).toBe(true);
    expect(metricDef('sleep_awake').lowerIsBetter).toBe(true);
    expect(metricDef('lift_1rm:bench press')).toMatchObject({
      source: 'lift_e1rm:bench press',
      label: 'Bench Press est. 1RM',
    });
    expect(formatQuantity(1.4, 'hm', 1)).toBe('1 h 24 min');
    expect(formatQuantity(0.4, 'hm', 1)).toBe('24 min');
  });

  it('says what a health challenge shares, and what needs explicit consent', () => {
    expect(healthShareNote('sleep_deep')).toContain("each other's deep sleep");
    expect(healthShareNote('steps')).toBeNull();
    expect(needsHealthConsent('sleep_latency')).toBe(true);
    expect(needsHealthConsent('hrv')).toBe(true);
    expect(needsHealthConsent('sleep')).toBe(false); // already open to challenges before
    expect(needsHealthConsent('distance')).toBe(false);
  });
});
