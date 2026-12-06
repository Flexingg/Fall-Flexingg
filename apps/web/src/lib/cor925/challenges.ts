/**
 * Cor925 Private Challenges client for Gauntlet.
 *
 * - Friends-only / private invite-link challenges (no global Discover at launch).
 * - Only derived daily scores for joined challenges are published to `challenges/{id}/scores/{uid}`.
 * - Standings are computed locally with `@gauntlet/shared`'s `computeStandings`.
 */
import {
  computeStandings,
  metricDef,
  type MetricAggregate,
  type MetricKey,
  type MetricRow,
  type ScoringMode,
  type Standing,
  type WeightGoalParams,
} from '@gauntlet/shared';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { extractChallengeDailyScores } from '../localHealth/challengePublisher';
import { randomCode } from './config';

export interface Cor925Challenge {
  id: string;
  ownerUid: string;
  members: string[];
  invited: string[];
  name: string;
  metric: MetricKey;
  aggregate: MetricAggregate;
  lowerIsBetter: boolean;
  scoring: ScoringMode;
  goal: number | null;
  startDate: string;
  endDate: string;
  timezone: string;
  stake: string | null;
  showEvents: boolean;
  inviteCode: string | null;
}

export interface CreateChallengeInput {
  name: string;
  metric: MetricKey;
  scoring: ScoringMode;
  goal?: number | null;
  startDate: string;
  endDate: string;
  timezone: string;
  stake?: string | null;
  showEvents?: boolean;
  /** Optional first invited friend (must have granted `gauntlet.challenges`). */
  firstInviteeUid?: string | null;
  /** Generate an 8-char private invite link in the same atomic batch. */
  withInviteLink?: boolean;
}

export interface ParticipantScoreDoc {
  uid: string;
  displayName: string;
  photoURL: string;
  daily: Record<string, number>;
}

/** Create a private challenge (and optional 8-char private invite link) atomically. */
export async function createPrivateChallenge(
  db: Firestore,
  ownerUid: string,
  input: CreateChallengeInput,
): Promise<{ id: string; inviteCode: string | null }> {
  const def = metricDef(input.metric);
  const ref = doc(collection(db, 'challenges'));
  const inviteCode = input.withInviteLink ? randomCode(8) : null;

  const payload = {
    ownerUid,
    members: [ownerUid],
    invited: input.firstInviteeUid ? [input.firstInviteeUid] : [],
    name: input.name.trim(),
    metric: input.metric,
    aggregate: def.aggregate,
    lowerIsBetter: def.lowerIsBetter,
    scoring: input.scoring,
    goal: input.goal ?? null,
    startDate: input.startDate,
    endDate: input.endDate,
    timezone: input.timezone,
    stake: input.stake?.trim() || null,
    stakeSettledAt: null,
    showEvents: input.showEvents === true,
    teamScoring: null,
    teams: null,
    recurrence: null,
    seriesId: null,
    seriesRound: null,
    inviteCode,
    created: serverTimestamp(),
    updated: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(ref, payload);
  if (inviteCode) {
    batch.set(doc(db, 'challengeInvites', inviteCode), {
      challengeId: ref.id,
      ownerUid,
      name: payload.name,
      metric: payload.metric,
      scoring: payload.scoring,
      startDate: payload.startDate,
      endDate: payload.endDate,
      created: serverTimestamp(),
    });
  }
  await batch.commit();
  return { id: ref.id, inviteCode };
}

export async function inviteFriendToChallenge(
  db: Firestore,
  challengeId: string,
  friendUid: string,
): Promise<void> {
  await updateDoc(doc(db, 'challenges', challengeId), {
    invited: arrayUnion(friendUid),
    updated: serverTimestamp(),
  });
}

export async function acceptChallengeInvite(
  db: Firestore,
  challengeId: string,
  uid: string,
): Promise<void> {
  await updateDoc(doc(db, 'challenges', challengeId), {
    members: arrayUnion(uid),
    invited: arrayRemove(uid),
    updated: serverTimestamp(),
  });
}

export async function declineChallengeInvite(
  db: Firestore,
  challengeId: string,
  uid: string,
): Promise<void> {
  await updateDoc(doc(db, 'challenges', challengeId), {
    invited: arrayRemove(uid),
    updated: serverTimestamp(),
  });
}

/** Look up an 8-char private invite code and join the challenge. */
export async function joinChallengeByCode(
  db: Firestore,
  code: string,
  uid: string,
): Promise<string> {
  const clean = code.trim().toUpperCase();
  const snap = await getDoc(doc(db, 'challengeInvites', clean));
  if (!snap.exists()) throw new Error('Challenge invite link not found.');
  const challengeId = snap.data().challengeId as string;
  await updateDoc(doc(db, 'challenges', challengeId), {
    members: arrayUnion(uid),
    updated: serverTimestamp(),
  });
  return challengeId;
}

export async function leaveOrDeleteChallenge(
  db: Firestore,
  challengeId: string,
  uid: string,
): Promise<void> {
  const ref = doc(db, 'challenges', challengeId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const members = (snap.data().members as string[] | undefined) ?? [];

  if (members.length <= 1 && members[0] === uid) {
    for (const sub of ['scores', 'events', 'feed'] as const) {
      const subSnap = await getDocs(collection(db, 'challenges', challengeId, sub));
      for (const d of subSnap.docs) await deleteDoc(d.ref);
    }
    const code = snap.data().inviteCode as string | null | undefined;
    if (code) await deleteDoc(doc(db, 'challengeInvites', code)).catch(() => {});
    await deleteDoc(ref);
    return;
  }

  await deleteDoc(doc(db, 'challenges', challengeId, 'scores', uid)).catch(() => {});
  await deleteDoc(doc(db, 'challenges', challengeId, 'events', uid)).catch(() => {});
  await updateDoc(ref, {
    members: arrayRemove(uid),
    updated: serverTimestamp(),
  });
}

/**
 * Compute and publish ONLY this user's derived daily scores for a joined challenge.
 * Raw health streams and raw weights never leave the device.
 */
export async function publishMyChallengeScores(
  db: Firestore,
  challenge: Pick<Cor925Challenge, 'id' | 'metric' | 'startDate' | 'endDate'>,
  uid: string,
  displayName: string,
  photoURL: string,
  localRows: readonly MetricRow[],
  weightGoal?: WeightGoalParams | null,
): Promise<Record<string, number>> {
  const daily = extractChallengeDailyScores(localRows, {
    metric: challenge.metric,
    startDate: challenge.startDate,
    endDate: challenge.endDate,
    weightGoal,
  });
  await setDoc(doc(db, 'challenges', challenge.id, 'scores', uid), {
    daily,
    displayName,
    photoURL,
    updated: serverTimestamp(),
  });
  return daily;
}

export async function listMyChallenges(db: Firestore, uid: string): Promise<Cor925Challenge[]> {
  const snap = await getDocs(
    query(collection(db, 'challenges'), where('members', 'array-contains', uid)),
  );
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      ownerUid: data.ownerUid as string,
      members: (data.members as string[]) ?? [],
      invited: (data.invited as string[]) ?? [],
      name: data.name as string,
      metric: data.metric as MetricKey,
      aggregate: data.aggregate as MetricAggregate,
      lowerIsBetter: Boolean(data.lowerIsBetter),
      scoring: data.scoring as ScoringMode,
      goal: (data.goal as number | null) ?? null,
      startDate: data.startDate as string,
      endDate: data.endDate as string,
      timezone: data.timezone as string,
      stake: (data.stake as string | null) ?? null,
      showEvents: Boolean(data.showEvents),
      inviteCode: (data.inviteCode as string | null) ?? null,
    };
  });
}

export async function loadChallengeStandings(
  db: Firestore,
  challenge: Cor925Challenge,
  asOf: string,
): Promise<{ standings: Standing[]; participants: ParticipantScoreDoc[] }> {
  const snap = await getDocs(collection(db, 'challenges', challenge.id, 'scores'));
  const participants: ParticipantScoreDoc[] = snap.docs.map((d) => {
    const data = d.data();
    return {
      uid: d.id,
      displayName: (data.displayName as string | undefined) ?? '',
      photoURL: (data.photoURL as string | undefined) ?? '',
      daily: (data.daily as Record<string, number> | undefined) ?? {},
    };
  });

  const series = participants.map((p) => ({
    userId: p.uid,
    days: Object.entries(p.daily).map(([date, value]) => ({ date, value })),
  }));

  const standings = computeStandings(
    {
      scoring: challenge.scoring,
      aggregate: challenge.aggregate,
      lowerIsBetter: challenge.lowerIsBetter,
      goal: challenge.goal,
      startDate: challenge.startDate,
      endDate: challenge.endDate,
      asOf,
    },
    series,
  );

  return { standings, participants };
}

export async function postChallengeNudge(
  db: Firestore,
  challengeId: string,
  uid: string,
  targetUid: string,
  text: string,
): Promise<void> {
  await addDoc(collection(db, 'challenges', challengeId, 'feed'), {
    uid,
    kind: 'nudge',
    targetUid,
    text: text.trim().slice(0, 300),
    created: serverTimestamp(),
  });
}
