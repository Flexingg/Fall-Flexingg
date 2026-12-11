import { describe, expect, it } from 'vitest';
import {
  dailyLimit,
  isFinal,
  sanitizeDaily,
  soleLeader,
  storedChallengeStatus,
  storedStandings,
  type StoredChallenge,
} from './challengeDoc.js';

const ch: StoredChallenge = {
  members: ['a', 'b', 'c'],
  metric: 'steps',
  aggregate: 'sum',
  lowerIsBetter: false,
  scoring: 'total',
  goal: null,
  startDate: '2026-12-01',
  endDate: '2026-12-07',
  timezone: 'UTC',
};
const at = (d: string) => new Date(`${d}T12:00:00Z`);

describe('stored challenges', () => {
  it('knows when it runs and when its result is final', () => {
    expect(storedChallengeStatus(ch, at('2026-11-30'))).toBe('upcoming');
    expect(storedChallengeStatus(ch, at('2026-12-07'))).toBe('active');
    expect(storedChallengeStatus(ch, at('2026-12-08'))).toBe('completed');
    // Two days for late numbers, then it's final.
    expect(isFinal(ch, at('2026-12-09'))).toBe(false);
    expect(isFinal(ch, at('2026-12-10'))).toBe(true);
  });

  it('ranks everyone, including members who never published', () => {
    const s = storedStandings(
      ch,
      [
        { uid: 'a', daily: { '2026-12-01': 5000, '2026-12-02': 6000 } },
        { uid: 'b', daily: { '2026-12-01': 9000, '2026-11-30': 99_999 } },
        { uid: 'x', daily: { '2026-12-01': 50_000 } },
      ],
      at('2026-12-03'),
    );
    expect(s.map((r) => [r.userId, r.score])).toEqual([
      ['a', 11000],
      ['b', 9000],
      ['c', 0],
    ]);
    expect(soleLeader(s)).toBe('a');
  });

  it('has no leader on a tie for first', () => {
    const s = storedStandings(
      ch,
      [
        { uid: 'a', daily: { '2026-12-01': 5000 } },
        { uid: 'b', daily: { '2026-12-01': 5000 } },
      ],
      at('2026-12-02'),
    );
    expect(soleLeader(s)).toBeNull();
  });
});

describe('believable numbers', () => {
  it('drops impossible days and keeps the rest', () => {
    expect(
      sanitizeDaily('steps', {
        '2026-12-01': 12000,
        '2026-12-02': 1_000_000,
        '2026-12-03': -5,
        '2026-12-04': Number.NaN,
        '2026-12-05': '900',
        nope: 10,
      }),
    ).toEqual({ daily: { '2026-12-01': 12000 }, dropped: 5 });
  });

  it('has limits for race times and lifts, and none for unknown metrics', () => {
    expect(dailyLimit('pace:run:5000')).toBe(86_400);
    expect(dailyLimit('lift_max:squat')).toBe(2000);
    expect(dailyLimit('custom:thing')).toBeNull();
  });
});
