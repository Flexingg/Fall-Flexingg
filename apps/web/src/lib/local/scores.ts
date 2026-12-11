/**
 * Publish this person's numbers to the challenges they are in: only each challenge's own metric,
 * only for its dates, worked out on the phone. Raw health records never leave the device, and for
 * weight challenges only "% of my own target" is sent, never a weight.
 */
import { addDays, isPaceMetric, metricDef, todayIn } from '@gauntlet/shared';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { extractChallengeDailyScores } from '../localHealth/challengePublisher';
import { storage } from '../storage';
import { LATE_DAYS, myParams, toChallenge, type ChallengeDoc } from './challenges';
import { ctx, hasCloud, localStore } from './ctx';
import { displayName, priorities } from './me';

const SENT_KEY = 'gauntlet.scores.sent.v1';

/** What was last sent per challenge (to skip writes that would change nothing). */
async function loadSent(): Promise<Record<string, string>> {
  try {
    return JSON.parse((await storage.get(SENT_KEY)) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

let running: Promise<number> | null = null;

/** Publish to every running challenge (or just `only`). Returns how many were written. */
export function publishScores(opts: { only?: string } = {}): Promise<number> {
  if (!hasCloud()) return Promise.resolve(0);
  if (opts.only) return run(opts.only);
  running ??= run().finally(() => (running = null));
  return running;
}

async function run(only?: string): Promise<number> {
  const db = ctx.db!;
  const uid = ctx.account!.uid;
  const { getChallenge } = await import('./challenges');
  let list: ChallengeDoc[];
  if (only) list = [await getChallenge(only)];
  else {
    const snap = await getDocs(
      query(collection(db, 'challenges'), where('members', 'array-contains', uid)),
    );
    list = snap.docs.map((d) => toChallenge(d.id, d.data()));
  }
  const open = list.filter((ch) => {
    const t = todayIn(ch.timezone);
    return ch.members.includes(uid) && t >= ch.startDate && t <= addDays(ch.endDate, LATE_DAYS);
  });
  if (!open.length) return 0;

  const earliest = open.reduce((m, c) => (c.startDate < m ? c.startDate : m), open[0]!.startDate);
  const paces = [...new Set(open.map((c) => c.metric).filter((m) => isPaceMetric(m)))];
  const rows = await localStore.mergedRows({
    from: addDays(earliest, -1),
    priorities: await priorities(),
    paces,
  });
  const name = await displayName();
  const sent = await loadSent();
  let written = 0;
  for (const ch of open) {
    const def = metricDef(ch.metric);
    const params = def.transform === 'weight_goal' ? await myParams(ch.id) : null;
    const daily = extractChallengeDailyScores(rows, {
      metric: ch.metric,
      startDate: ch.startDate,
      endDate: ch.endDate,
      weightGoal: params?.weightGoal ?? null,
    });
    const fingerprint = JSON.stringify([daily, name]);
    if (sent[ch.id] === fingerprint) continue;
    await setDoc(
      doc(db, 'challenges', ch.id, 'scores', uid),
      { daily, displayName: name, photoURL: ctx.account!.photoURL, updated: serverTimestamp() },
      { merge: true },
    );
    sent[ch.id] = fingerprint;
    written++;
  }
  // Forget challenges that are no longer running.
  for (const id of Object.keys(sent)) if (!open.some((c) => c.id === id)) delete sent[id];
  await storage.set(SENT_KEY, JSON.stringify(sent));
  return written;
}
