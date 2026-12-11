/**
 * The decisions the Cloud Functions make, kept free of Firestore so they can be tested: who to tell
 * when the lead changes, what a finished challenge's result is, and what the next round of a
 * recurring challenge looks like.
 */
import {
  computeTeamScores,
  nextRoundDates,
  ordinal,
  soleLeader,
  storedStandings,
  type NotificationKind,
  type Recurrence,
  type StoredChallenge,
  type StoredScore,
  type TeamScoring,
} from '@gauntlet/shared';

/** Someone who lost the lead hears about it at most this often per challenge. */
export const LEAD_ALERT_QUIET_MS = 6 * 60 * 60 * 1000;

export interface Notice {
  /** Stable per event, so a retried function writes the same inbox doc instead of a second one. */
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  url: string | null;
}

/** `challenges/{id}` as the functions read it. */
export interface ChallengeDoc extends StoredChallenge {
  ownerUid: string;
  invited: string[];
  name: string;
  solo: unknown;
  teams: Record<string, { name: string; color: string; position: number }> | null;
  teamScoring: TeamScoring | null;
  recurrence: Recurrence | null;
  seriesId: string | null;
  seriesRound: number | null;
  [key: string]: unknown;
}

export interface ScoreDoc extends StoredScore {
  displayName?: string | null;
  teamId?: string | null;
}

/** `challengeState/{id}`: what the functions remember about a challenge. Members read it. */
export interface ChallengeState {
  members: string[];
  leaderUid: string | null;
  /** uid -> when they were last told they lost the lead (ms). */
  leadAlerts: Record<string, number>;
  finalizedAt: number | null;
  results: { uid: string; rank: number; score: number | null }[] | null;
  teamResults: { teamId: string; rank: number; score: number | null }[] | null;
  nextRoundId: string | null;
}

export const emptyState = (members: string[]): ChallengeState => ({
  members,
  leaderUid: null,
  leadAlerts: {},
  finalizedAt: null,
  results: null,
  teamResults: null,
  nextRoundId: null,
});

const isGroup = (ch: ChallengeDoc) => !ch.solo && ch.members.length > 1;

/**
 * After a score changed while the challenge is running: who leads now, and whether the person who
 * led before should hear about it. Ties and "nobody has a number yet" keep the old leader.
 */
export function leadChange(
  id: string,
  ch: ChallengeDoc,
  scores: readonly ScoreDoc[],
  state: ChallengeState,
  now: Date,
): { leaderUid: string | null; alert: { uid: string; notice: Notice } | null } {
  const leader = soleLeader(storedStandings(ch, scores, now)) ?? state.leaderUid;
  const prev = state.leaderUid;
  if (!isGroup(ch) || !prev || !leader || prev === leader || !ch.members.includes(prev))
    return { leaderUid: leader, alert: null };
  const last = state.leadAlerts[prev] ?? 0;
  if (now.getTime() - last < LEAD_ALERT_QUIET_MS) return { leaderUid: leader, alert: null };
  const name = scores.find((s) => s.uid === leader)?.displayName?.trim() || 'Someone';
  return {
    leaderUid: leader,
    alert: {
      uid: prev,
      notice: {
        id: `lead:${id}:${now.getTime()}`,
        kind: 'lead_change',
        title: 'You lost the lead',
        body: `${name} just took the lead in ${ch.name}.`,
        url: `/c/${id}`,
      },
    },
  };
}

export interface FinalResult {
  results: NonNullable<ChallengeState['results']>;
  teamResults: ChallengeState['teamResults'];
  /** What each member is told. */
  notices: Map<string, Notice>;
}

/** The final standings of a challenge and the "it's over" message for each member. */
export function finalResult(
  id: string,
  ch: ChallengeDoc,
  scores: readonly ScoreDoc[],
  now: Date,
): FinalResult {
  const standings = storedStandings(ch, scores, now);
  const results = standings.map((s) => ({ uid: s.userId, rank: s.rank, score: s.score }));
  let teamResults: ChallengeState['teamResults'] = null;
  const teamOf = new Map(scores.map((s) => [s.uid, s.teamId ?? null]));
  if (ch.teams && ch.teamScoring) {
    const scoreOf = new Map(results.map((r) => [r.uid, r.score]));
    teamResults = computeTeamScores(
      { mode: ch.teamScoring, scoring: ch.scoring, lowerIsBetter: ch.lowerIsBetter },
      Object.keys(ch.teams).map((teamId) => ({
        id: teamId,
        memberScores: ch.members
          .filter((m) => teamOf.get(m) === teamId)
          .map((m) => scoreOf.get(m) ?? null),
      })),
    ).map((t) => ({ teamId: t.teamId, rank: t.rank, score: t.score }));
  }

  const notices = new Map<string, Notice>();
  if (isGroup(ch))
    for (const r of results) {
      let body: string;
      if (teamResults) {
        const t = teamResults.find((x) => x.teamId === teamOf.get(r.uid));
        const team = t && ch.teams?.[t.teamId]?.name;
        body =
          !t || !team || t.score == null
            ? 'The challenge has ended.'
            : t.rank === 1
              ? `${team} won!`
              : `${team} finished ${ordinal(t.rank)} out of ${teamResults.length}.`;
      } else
        body =
          r.score == null
            ? 'The challenge has ended.'
            : r.rank === 1
              ? `You won! First place out of ${results.length}.`
              : `You finished ${ordinal(r.rank)} out of ${results.length}.`;
      notices.set(r.uid, {
        id: `fin:${id}`,
        kind: 'challenge_finished',
        title: `${ch.name} is over`,
        body,
        url: `/c/${id}/result`,
      });
    }
  return { results, teamResults, notices };
}

/**
 * The next round of a recurring challenge, or null when it doesn't repeat (or ran its rounds).
 * The owner is its only member; with carry-over, everyone else who played is invited again.
 */
export function nextRound(
  id: string,
  ch: ChallengeDoc,
  inviteCode: string,
): { doc: Record<string, unknown>; invitees: string[]; round: number } | null {
  const r = ch.recurrence;
  if (!r || ch.solo || !ch.members.includes(ch.ownerUid)) return null;
  const round = (ch.seriesRound ?? 1) + 1;
  if (r.maxRounds != null && round > r.maxRounds) return null;
  const { start, end } = nextRoundDates(ch.startDate, ch.endDate);
  const invitees = r.carryOver === false ? [] : ch.members.filter((m) => m !== ch.ownerUid);
  const copy = (k: string) => ch[k] ?? null;
  return {
    round,
    invitees,
    doc: {
      ownerUid: ch.ownerUid,
      members: [ch.ownerUid],
      invited: invitees,
      name: ch.name,
      metric: ch.metric,
      aggregate: ch.aggregate,
      lowerIsBetter: ch.lowerIsBetter,
      scoring: ch.scoring,
      goal: ch.goal,
      startDate: start,
      endDate: end,
      timezone: ch.timezone,
      stake: copy('stake'),
      stakeSettledAt: null,
      showEvents: copy('showEvents') ?? false,
      teamScoring: ch.teamScoring ?? null,
      teams: ch.teams ?? null,
      recurrence: r,
      seriesId: ch.seriesId ?? id,
      seriesRound: round,
      inviteCode,
      solo: null,
      rematchOf: null,
    },
  };
}

export const newRoundNotice = (nextId: string, ch: ChallengeDoc, round: number): Notice => ({
  id: `inv:${nextId}`,
  kind: 'new_round',
  title: `${ch.name}: round ${round}`,
  body: 'A new round is starting. Open it to join.',
  url: `/c/${nextId}`,
});

export const inviteNotice = (id: string, ch: ChallengeDoc, fromName: string): Notice => ({
  id: `inv:${id}`,
  kind: 'challenge_invite',
  title: `You're invited: ${ch.name}`,
  body: `${fromName} invited you. Open it to join.`,
  url: `/c/${id}`,
});

export const friendRequestNotice = (reqId: string, fromName: string): Notice => ({
  id: `fr:${reqId}`,
  kind: 'friend_request',
  title: `${fromName} wants to be friends`,
  body: 'Accept to invite each other to challenges.',
  url: '/friends',
});

export const nudgeNotice = (
  id: string,
  eventId: string,
  ch: ChallengeDoc,
  fromName: string,
  text?: string | null,
): Notice => ({
  id: `nudge:${id}:${eventId}`,
  kind: 'nudge',
  title: `${fromName} nudged you`,
  body: text?.trim() ? text.trim().slice(0, 200) : `Time to move in ${ch.name}.`,
  url: `/c/${id}`,
});

/** People added to `invited` by this write. */
export const newInvitees = (
  before: readonly string[] | undefined,
  after: readonly string[] | undefined,
) => (after ?? []).filter((u) => !(before ?? []).includes(u));

/** Same alphabet and length rules as the app's invite codes (rules require [A-Za-z0-9]{8}). */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function randomCode(length: number, bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  return out;
}
