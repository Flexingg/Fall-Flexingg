/**
 * Gauntlet's Cloud Functions (codebase `gauntlet` in the Cor925 project). The phones do the
 * scoring; these do what no phone can be trusted or awake to do:
 *  - check published scores and tell someone when they lose the lead,
 *  - write down a challenge's result once late numbers stop counting, and start the next round
 *    of a recurring one,
 *  - notify people of invites, friend requests and nudges.
 * Everything they remember lives in `challengeState/{id}` (members read it, nobody writes it).
 */
import { randomBytes } from 'node:crypto';
import {
  addDays,
  isFinal,
  sanitizeDaily,
  storedChallengeStatus,
  todayIn,
  LATE_DAYS,
} from '@gauntlet/shared';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentSnapshot } from 'firebase-admin/firestore';
import { logger, setGlobalOptions } from 'firebase-functions';
import {
  onDocumentCreated,
  onDocumentDeleted,
  onDocumentUpdated,
  onDocumentWritten,
} from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { deliver } from './deliver.js';
import {
  emptyState,
  finalResult,
  friendRequestNotice,
  inviteNotice,
  leadChange,
  newInvitees,
  newRoundNotice,
  nextRound,
  nudgeNotice,
  randomCode,
  type ChallengeDoc,
  type ChallengeState,
  type ScoreDoc,
} from './logic.js';

initializeApp();
setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

const db = () => getFirestore();
const stateRef = (id: string) => db().doc(`challengeState/${id}`);

async function readState(id: string, ch: ChallengeDoc): Promise<ChallengeState> {
  const snap = await stateRef(id).get();
  return {
    ...emptyState(ch.members),
    ...(snap.data() as Partial<ChallengeState> | undefined),
    members: ch.members,
  };
}

async function readScores(id: string): Promise<ScoreDoc[]> {
  const snap = await db().collection(`challenges/${id}/scores`).get();
  return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<ScoreDoc, 'uid'>) }));
}

async function displayName(uid: string, fallback?: unknown): Promise<string> {
  if (typeof fallback === 'string' && fallback.trim()) return fallback.trim();
  const p = await db().doc(`users/${uid}`).get();
  const n = p.get('displayName');
  return typeof n === 'string' && n.trim() ? n.trim() : 'A friend';
}

// ---------- Scores ----------

export const onScoreWritten = onDocumentWritten('challenges/{cid}/scores/{uid}', async (event) => {
  const after = event.data?.after;
  if (!after?.exists) return;
  const { cid } = event.params;
  const chSnap = await db().doc(`challenges/${cid}`).get();
  if (!chSnap.exists) return;
  const ch = chSnap.data() as ChallengeDoc;

  // Numbers no body or watch produces are dropped (the rewrite triggers this once more, clean).
  const { daily, dropped } = sanitizeDaily(
    ch.metric,
    (after.get('daily') ?? {}) as Record<string, unknown>,
  );
  if (dropped > 0) {
    logger.info('dropped unbelievable days', { cid, uid: event.params.uid, dropped });
    await after.ref.update({ daily });
    return;
  }

  const now = new Date();
  if (storedChallengeStatus(ch, now) !== 'active') return;
  const state = await readState(cid, ch);
  const { leaderUid, alert } = leadChange(cid, ch, await readScores(cid), state, now);
  if (leaderUid === state.leaderUid && !alert) return;
  await stateRef(cid).set(
    {
      members: ch.members,
      leaderUid,
      ...(alert ? { leadAlerts: { ...state.leadAlerts, [alert.uid]: now.getTime() } } : {}),
    },
    { merge: true },
  );
  if (alert) await deliver(alert.uid, alert.notice);
});

// ---------- Challenge changes: invites, and keeping challengeState's member list current ----------

export const onChallengeUpdated = onDocumentUpdated('challenges/{cid}', async (event) => {
  const before = event.data?.before.data() as ChallengeDoc | undefined;
  const after = event.data?.after.data() as ChallengeDoc | undefined;
  if (!before || !after) return;
  const { cid } = event.params;
  const added = newInvitees(before.invited, after.invited);
  if (added.length) {
    const from = await displayName(after.ownerUid);
    await Promise.all(added.map((uid) => deliver(uid, inviteNotice(cid, after, from))));
  }
  if (before.members.join() !== after.members.join()) {
    const state = await stateRef(cid).get();
    if (state.exists) await state.ref.update({ members: after.members });
  }
});

export const onChallengeDeleted = onDocumentDeleted('challenges/{cid}', async (event) => {
  await stateRef(event.params.cid).delete();
});

// ---------- Friend requests and nudges ----------

export const onFriendRequest = onDocumentCreated('friendRequests/{reqId}', async (event) => {
  const req = event.data?.data();
  if (!req || typeof req.to !== 'string' || typeof req.from !== 'string') return;
  const from = await displayName(req.from, req.fromName);
  await deliver(req.to, friendRequestNotice(event.params.reqId, from));
});

export const onFeedEvent = onDocumentCreated('challenges/{cid}/feed/{eventId}', async (event) => {
  const e = event.data?.data();
  if (!e || e.kind !== 'nudge' || typeof e.targetUid !== 'string' || e.targetUid === e.uid) return;
  const { cid, eventId } = event.params;
  const ch = (await db().doc(`challenges/${cid}`).get()).data() as ChallengeDoc | undefined;
  if (!ch || !ch.members.includes(e.targetUid)) return;
  const score = await db().doc(`challenges/${cid}/scores/${e.uid}`).get();
  const from = await displayName(e.uid, score.get('displayName'));
  await deliver(e.targetUid, nudgeNotice(cid, eventId, ch, from, e.text));
});

// ---------- Finishing challenges ----------

async function finalize(snap: DocumentSnapshot, now: Date): Promise<boolean> {
  const id = snap.id;
  const ch = snap.data() as ChallengeDoc;
  if (!isFinal(ch, now)) return false;
  const state = await readState(id, ch);
  if (state.finalizedAt) return false;

  const { results, teamResults, notices } = finalResult(id, ch, await readScores(id), now);

  // The next round, if it repeats: its doc, its invite code and the owner's score doc together.
  let nextRoundId: string | null = null;
  const next = nextRound(id, ch, randomCode(8, randomBytes(8)));
  if (next) {
    const ref = db().collection('challenges').doc();
    nextRoundId = ref.id;
    const owner = await db().doc(`challenges/${id}/scores/${ch.ownerUid}`).get();
    const batch = db().batch();
    batch.set(ref, {
      ...next.doc,
      created: FieldValue.serverTimestamp(),
      updated: FieldValue.serverTimestamp(),
    });
    batch.set(db().doc(`challengeInvites/${next.doc.inviteCode as string}`), {
      challengeId: ref.id,
      ownerUid: ch.ownerUid,
      ownerName: await displayName(ch.ownerUid, owner.get('displayName')),
      name: ch.name,
      metric: ch.metric,
      scoring: ch.scoring,
      startDate: next.doc.startDate,
      endDate: next.doc.endDate,
      stake: next.doc.stake ?? null,
      created: FieldValue.serverTimestamp(),
    });
    batch.set(ref.collection('scores').doc(ch.ownerUid), {
      daily: {},
      displayName: owner.get('displayName') ?? null,
      photoURL: owner.get('photoURL') ?? null,
      teamId: owner.get('teamId') ?? null,
      updated: FieldValue.serverTimestamp(),
    });
    batch.set(stateRef(ref.id), emptyState([ch.ownerUid]));
    await batch.commit();
  }

  await stateRef(id).set(
    { members: ch.members, finalizedAt: now.getTime(), results, teamResults, nextRoundId },
    { merge: true },
  );
  for (const [uid, n] of notices) await deliver(uid, n);
  if (next && nextRoundId)
    for (const uid of next.invitees)
      await deliver(uid, newRoundNotice(nextRoundId, ch, next.round));
  return true;
}

/**
 * Every hour: challenges whose late-number window just closed. The query looks a few days back so
 * a missed run catches up; `challengeState.finalizedAt` keeps each one from finishing twice.
 */
export const finalizeChallenges = onSchedule(
  { schedule: 'every 60 minutes', timeoutSeconds: 540 },
  async () => {
    const now = new Date();
    const today = todayIn('UTC', now);
    const snap = await db()
      .collection('challenges')
      .where('endDate', '>=', addDays(today, -(LATE_DAYS + 5)))
      .where('endDate', '<=', addDays(today, -LATE_DAYS + 1))
      .get();
    let done = 0;
    for (const d of snap.docs) {
      try {
        if (await finalize(d, now)) done++;
      } catch (err) {
        logger.error('finalize failed', { id: d.id, err: String(err) });
      }
    }
    logger.info('finalized', { checked: snap.size, done });
  },
);
