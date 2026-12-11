import { describe, expect, it } from 'vitest';
import {
  emptyState,
  finalResult,
  leadChange,
  LEAD_ALERT_QUIET_MS,
  newInvitees,
  nextRound,
  randomCode,
  type ChallengeDoc,
  type ScoreDoc,
} from './logic.js';

const ch = (over: Partial<ChallengeDoc> = {}): ChallengeDoc => ({
  ownerUid: 'a',
  members: ['a', 'b', 'c'],
  invited: [],
  name: 'Step it up',
  metric: 'steps',
  aggregate: 'sum',
  lowerIsBetter: false,
  scoring: 'total',
  goal: null,
  startDate: '2026-12-01',
  endDate: '2026-12-07',
  timezone: 'UTC',
  solo: null,
  teams: null,
  teamScoring: null,
  recurrence: null,
  seriesId: null,
  seriesRound: null,
  ...over,
});

const score = (uid: string, total: number, extra: Partial<ScoreDoc> = {}): ScoreDoc => ({
  uid,
  daily: { '2026-12-02': total },
  displayName: uid.toUpperCase(),
  ...extra,
});

const during = new Date('2026-12-04T12:00:00Z');

describe('leadChange', () => {
  it('tells the old leader who passed them', () => {
    const state = { ...emptyState(['a', 'b', 'c']), leaderUid: 'a' };
    const r = leadChange('x', ch(), [score('a', 100), score('b', 200)], state, during);
    expect(r.leaderUid).toBe('b');
    expect(r.alert?.uid).toBe('a');
    expect(r.alert?.notice.body).toBe('B just took the lead in Step it up.');
  });

  it('stays quiet inside the quiet window, but still records the new leader', () => {
    const state = {
      ...emptyState(['a', 'b']),
      leaderUid: 'a',
      leadAlerts: { a: during.getTime() - LEAD_ALERT_QUIET_MS + 1000 },
    };
    const r = leadChange('x', ch(), [score('a', 100), score('b', 200)], state, during);
    expect(r).toEqual({ leaderUid: 'b', alert: null });
  });

  it('keeps the old leader on a tie, and says nothing the first time someone leads', () => {
    const tie = leadChange(
      'x',
      ch(),
      [score('a', 100), score('b', 100)],
      { ...emptyState([]), leaderUid: 'a' },
      during,
    );
    expect(tie).toEqual({ leaderUid: 'a', alert: null });
    const first = leadChange('x', ch(), [score('a', 100)], emptyState([]), during);
    expect(first).toEqual({ leaderUid: 'a', alert: null });
  });

  it('never alerts in a solo challenge', () => {
    const r = leadChange(
      'x',
      ch({ members: ['a'], solo: { kind: 'target' } }),
      [score('a', 1)],
      { ...emptyState([]), leaderUid: 'z' },
      during,
    );
    expect(r.alert).toBeNull();
  });
});

describe('finalResult', () => {
  const after = new Date('2026-12-11T12:00:00Z');

  it('ranks everyone, including members with no numbers', () => {
    const r = finalResult('x', ch(), [score('a', 100), score('b', 300)], after);
    expect(r.results.map((x) => [x.uid, x.rank])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', 3],
    ]);
    expect(r.notices.get('b')?.body).toBe('You won! First place out of 3.');
    expect(r.notices.get('a')?.body).toBe('You finished 2nd out of 3.');
    expect(r.notices.get('c')?.body).toBe('You finished 3rd out of 3.');
    expect(r.notices.get('a')?.id).toBe('fin:x');
  });

  it('reports team results to team members', () => {
    const teams = {
      t1: { name: 'Red', color: 'red', position: 0 },
      t2: { name: 'Blue', color: 'blue', position: 1 },
    };
    const r = finalResult(
      'x',
      ch({ members: ['a', 'b'], teams, teamScoring: 'sum' }),
      [score('a', 100, { teamId: 't1' }), score('b', 300, { teamId: 't2' })],
      after,
    );
    expect(r.teamResults).toEqual([
      { teamId: 't2', rank: 1, score: 300 },
      { teamId: 't1', rank: 2, score: 100 },
    ]);
    expect(r.notices.get('b')?.body).toBe('Blue won!');
    expect(r.notices.get('a')?.body).toBe('Red finished 2nd out of 2.');
  });

  it('sends nothing for a solo challenge', () => {
    const r = finalResult(
      'x',
      ch({ members: ['a'], solo: { kind: 'target' } }),
      [score('a', 1)],
      after,
    );
    expect(r.notices.size).toBe(0);
  });
});

describe('nextRound', () => {
  const rec = { every: 'week' as const, carryOver: true, maxRounds: 3 };

  it('starts the day after, same length, owner in and the others invited', () => {
    const n = nextRound('x', ch({ recurrence: rec, seriesId: 'x', seriesRound: 1 }), 'ABCD2345')!;
    expect(n.round).toBe(2);
    expect(n.invitees).toEqual(['b', 'c']);
    expect(n.doc).toMatchObject({
      members: ['a'],
      invited: ['b', 'c'],
      startDate: '2026-12-08',
      endDate: '2026-12-14',
      seriesId: 'x',
      seriesRound: 2,
      inviteCode: 'ABCD2345',
      rematchOf: null,
    });
  });

  it('stops after the last round, without carry-over invites nobody, and skips non-repeating ones', () => {
    expect(nextRound('x', ch({ recurrence: rec, seriesRound: 3 }), 'C')).toBeNull();
    expect(nextRound('x', ch({ recurrence: { ...rec, carryOver: false } }), 'C')!.invitees).toEqual(
      [],
    );
    expect(nextRound('x', ch(), 'C')).toBeNull();
    expect(nextRound('x', ch({ recurrence: rec, members: ['b', 'c'] }), 'C')).toBeNull();
  });
});

describe('helpers', () => {
  it('finds new invitees', () => {
    expect(newInvitees(['a'], ['a', 'b'])).toEqual(['b']);
    expect(newInvitees(undefined, ['a'])).toEqual(['a']);
  });

  it('makes codes the rules accept', () => {
    const code = randomCode(8, new Uint8Array([0, 1, 2, 3, 250, 251, 252, 255]));
    expect(code).toMatch(/^[A-Za-z0-9]{8}$/);
  });
});
