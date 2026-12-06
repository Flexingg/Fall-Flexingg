import { describe, expect, it } from 'vitest';
import { LocalHealthStore, extractChallengeDailyScores, type KeyValueStore } from '../localHealth';
import { mapHevyWorkoutsToLocal, mapLiftosaurWorkoutsToLocal } from '../strength';
import { COR925_URLS, randomCode } from './config';

function memoryKv(): KeyValueStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => {
      if (v === null) m.delete(k);
      else m.set(k, v);
    },
  };
}

describe('Cor925 config & invite codes', () => {
  it('generates 8-char unambiguous codes matching firestore.rules regex', () => {
    for (let i = 0; i < 20; i++) {
      const code = randomCode(8);
      expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
      expect(code).toMatch(/^[A-Za-z0-9]{8}$/);
    }
  });

  it('points privacy, account deletion, and invite links at cor925.com', () => {
    expect(COR925_URLS.privacy).toBe('https://cor925.com/privacy');
    expect(COR925_URLS.deleteAccount).toBe('https://cor925.com/delete-account');
    expect(COR925_URLS.friendInvite('ABCD2345')).toBe('https://gauntlet.cor925.com/f/ABCD2345');
    expect(COR925_URLS.challengeInvite('STEP2345')).toBe('https://gauntlet.cor925.com/c/STEP2345');
  });
});

describe('Phase 2 strength -> LocalHealthStore -> private challenge score pipeline', () => {
  it('merges Hevy and Liftosaur locally without double-counting and publishes only the joined lift metric', async () => {
    const store = new LocalHealthStore(memoryKv());
    const hevy = mapHevyWorkoutsToLocal(
      [
        {
          id: 'h1',
          title: 'Push',
          start_time: '2026-12-06T12:00:00Z',
          exercises: [
            { title: 'Bench Press', sets: [{ type: 'normal', weight_kg: 100, reps: 5 }] },
          ],
        },
      ],
      { nowMs: 1 },
    );
    const liftosaur = mapLiftosaurWorkoutsToLocal(
      [
        {
          id: 'l1',
          name: 'Push Mirror',
          date: '2026-12-06',
          entries: [
            {
              exercise: { name: 'Bench Press' },
              sets: [{ isCompleted: true, completedReps: 5, completedWeight: { value: 95, unit: 'kg' } }],
            },
          ],
        },
      ],
      { nowMs: 2 },
    );

    await store.upsertMetrics([...hevy.metrics, ...liftosaur.metrics]);
    const merged = await store.mergedRows({ from: '2026-12-01', to: '2026-12-07' });

    // Highest single source wins (100 kg Hevy vs 95 kg Liftosaur — never summed)
    const scores = extractChallengeDailyScores(merged, {
      metric: 'lift_max:bench press',
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    expect(scores).toEqual({ '2026-12-06': 100 });
  });
});
