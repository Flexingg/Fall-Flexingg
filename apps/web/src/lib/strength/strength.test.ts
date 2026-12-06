import { describe, expect, it } from 'vitest';
import { mapHevyWorkoutsToLocal, mapLiftosaurWorkoutsToLocal } from './index';

describe('on-device Hevy connector', () => {
  it('excludes warm-ups and computes volume, working sets, heaviest set, and Epley 1RM', () => {
    const res = mapHevyWorkoutsToLocal(
      [
        {
          id: 'w1',
          title: 'Upper A',
          start_time: '2026-12-06T14:00:00Z',
          end_time: '2026-12-06T14:45:00Z',
          exercises: [
            {
              title: 'Bench Press',
              sets: [
                { type: 'warmup', weight_kg: 40, reps: 10 },
                { type: 'normal', weight_kg: 80, reps: 5 },
                { type: 'normal', weight_kg: 90, reps: 3 },
              ],
            },
          ],
        },
      ],
      { nowMs: 1000 },
    );

    const val = (m: string) => res.metrics.find((r) => r.metric === m)?.value;
    expect(val('lift_sets')).toBe(2);
    expect(val('lift_volume')).toBe(80 * 5 + 90 * 3);
    expect(val('lift_max:bench press')).toBe(90);
    expect(val('lift_1rm:bench press')).toBeCloseTo(99, 0);
    expect(val('lift_e1rm:bench press')).toBeCloseTo(99, 0);
    expect(res.events).toEqual([
      {
        id: 'hevy:w1',
        date: '2026-12-06',
        label: 'Upper A · 2 sets',
        sport: 'strength',
        durationMin: 45,
        source: 'hevy',
      },
    ]);
  });
});

describe('on-device Liftosaur connector', () => {
  it('converts lb to kg, ignores warm-ups and uncompleted sets, and derives lift metrics', () => {
    const res = mapLiftosaurWorkoutsToLocal(
      [
        {
          id: 'ls-1',
          name: 'Leg Day',
          date: '2026-12-06',
          entries: [
            {
              exercise: { name: 'Squat' },
              sets: [
                { isWarmup: true, isCompleted: true, completedReps: 8, completedWeight: { value: 135, unit: 'lb' } },
                { isCompleted: false, reps: 5, weight: { value: 225, unit: 'lb' } },
                { isCompleted: true, completedReps: 5, completedWeight: { value: 225, unit: 'lb' } },
              ],
            },
          ],
        },
      ],
      { nowMs: 2000 },
    );

    const val = (m: string) => res.metrics.find((r) => r.metric === m)?.value;
    expect(val('lift_sets')).toBe(1);
    expect(val('lift_max:squat')).toBeCloseTo(102.06, 1);
    expect(val('lift_volume')).toBeCloseTo(102.06 * 5, 0);
    expect(res.events[0]?.label).toBe('Leg Day · 1 sets');
  });
});
