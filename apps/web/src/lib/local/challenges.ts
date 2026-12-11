/**
 * Challenges on Cor925 Firestore, answered in the app with the same scoring code the server used.
 *
 * challenges/{id}            the rules, `members` (joined) and `invited` (uids), teams, side bet
 * challenges/{id}/scores/{uid}  each member's daily numbers for this challenge only (published by
 *                               their own phone, see scores.ts), their name and team
 * challengeInvites/{code}    an invite link's preview
 *
 * Standings, the graph, results and side bets are worked out here from the scores documents.
 */
import {
  addDays,
  computeStandings,
  computeTeamScores,
  createChallengeSchema,
  DATES_FIXED_MESSAGE,
  daysBetween,
  maxDate,
  metricDef,
  metricTitle,
  needsHealthConsent,
  needsWeightGoal,
  progressSeries,
  rematchName,
  respondChallengeSchema,
  joinChallengeSchema,
  soloGraph,
  soloProgress,
  soloScoring,
  stakeOutcome,
  todayIn,
  updateChallengeSchema,
  validateRules,
  type ChallengeDetail,
  type ChallengeProgress,
  type ChallengeResult,
  type ChallengeStatus,
  type ChallengeSummary,
  type ChallengeTeam,
  type MetricAggregate,
  type MetricKey,
  type ParticipantParams,
  type PublicUser,
  type SeriesInfo,
  type Recurrence,
  type ScoringMode,
  type ScoringRules,
  type SoloConfig,
  type SoloProgress,
  type StakeInfo,
  type StandingRow,
  type TeamScoring,
  LATE_DAYS,
  scoreSeries,
  storedChallengeStatus,
  storedScoringRules,
} from '@gauntlet/shared';
import {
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
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { badRequest, forbidden, notFound } from '../apiError';
import { randomCode } from '../cor925/config';
import { cloud, hasCloud, localStore } from './ctx';
import { getPref, setPref } from './prefs';
import { route } from './router';
import { getUsers, publicUser, rememberUser } from './users';

const MAX_DAYS = 366;
const PROGRESS_LINES = 7;
export { LATE_DAYS };

export interface TeamDef {
  name: string;
  color: string;
  position: number;
}

export interface ChallengeDoc {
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
  stakeSettledAt: string | null;
  showEvents: boolean;
  teamScoring: TeamScoring | null;
  teams: Record<string, TeamDef> | null;
  recurrence: Recurrence | null;
  seriesId: string | null;
  seriesRound: number | null;
  inviteCode: string | null;
  solo: SoloConfig | null;
  rematchOf: string | null;
}

export interface ScoreDoc {
  uid: string;
  daily: Record<string, number>;
  displayName: string;
  teamId: string | null;
  updated: string | null;
}

const iso = (v: unknown): string | null =>
  v instanceof Timestamp ? v.toDate().toISOString() : typeof v === 'string' ? v : null;

export function toChallenge(id: string, d: DocumentData): ChallengeDoc {
  return {
    id,
    ownerUid: d.ownerUid,
    members: d.members ?? [],
    invited: d.invited ?? [],
    name: d.name,
    metric: d.metric,
    aggregate: d.aggregate,
    lowerIsBetter: !!d.lowerIsBetter,
    scoring: d.scoring,
    goal: d.goal ?? null,
    startDate: d.startDate,
    endDate: d.endDate,
    timezone: d.timezone,
    stake: d.stake ?? null,
    stakeSettledAt: iso(d.stakeSettledAt),
    showEvents: !!d.showEvents,
    teamScoring: d.teamScoring ?? null,
    teams: d.teams ?? null,
    recurrence: d.recurrence ?? null,
    seriesId: d.seriesId ?? null,
    seriesRound: d.seriesRound ?? null,
    inviteCode: d.inviteCode ?? null,
    solo: d.solo ?? null,
    rematchOf: d.rematchOf ?? null,
  };
}

export async function getChallenge(id: string): Promise<ChallengeDoc> {
  const { db } = cloud();
  const snap = await getDoc(doc(db, 'challenges', id)).catch((err) => {
    // A challenge you were never part of reads as "permission denied": same as not found.
    if ((err as { code?: string })?.code === 'permission-denied') return null;
    throw err;
  });
  if (!snap?.exists()) throw notFound('Challenge not found');
  return toChallenge(snap.id, snap.data());
}

export async function getScores(ch: ChallengeDoc): Promise<ScoreDoc[]> {
  const { db, uid } = cloud();
  if (!ch.members.includes(uid)) return [];
  const snap = await getDocs(collection(db, 'challenges', ch.id, 'scores'));
  return snap.docs
    .filter((d) => ch.members.includes(d.id))
    .map((d) => {
      const x = d.data();
      rememberUser(d.id, x.displayName);
      return {
        uid: d.id,
        daily: (x.daily as Record<string, number>) ?? {},
        displayName: (x.displayName as string) ?? '',
        teamId: (x.teamId as string | null) ?? null,
        updated: iso(x.updated),
      };
    });
}

export const challengeToday = (ch: Pick<ChallengeDoc, 'timezone'>) => todayIn(ch.timezone);

export const challengeStatus = (ch: ChallengeDoc): ChallengeStatus => storedChallengeStatus(ch);

export const scoringRules = (ch: ChallengeDoc): ScoringRules => storedScoringRules(ch);

const seriesOf = (scores: ScoreDoc[]) => scoreSeries(scores);

/** This person's own settings for a challenge (their weight target), kept with their prefs. */
export async function myParams(challengeId: string): Promise<ParticipantParams | null> {
  const all = await getPref<Record<string, ParticipantParams>>('challengeParams', {});
  return all[challengeId] ?? null;
}

async function saveMyParams(challengeId: string, params: ParticipantParams | null) {
  const all = { ...(await getPref<Record<string, ParticipantParams>>('challengeParams', {})) };
  if (params) all[challengeId] = params;
  else delete all[challengeId];
  await setPref('challengeParams', all);
}

/** Weight challenges need each person's own target; everything else takes no settings. */
function checkParams(metric: string, params: ParticipantParams | undefined | null) {
  if (!needsWeightGoal(metric as MetricKey)) return null;
  if (!params?.weightGoal)
    throw Object.assign(badRequest('Pick whether you want to lose or gain, and your target.'), {
      code: 'needs_weight_goal',
    });
  return { weightGoal: params.weightGoal };
}

async function soloFor(ch: ChallengeDoc, scores: ScoreDoc[]): Promise<SoloProgress | null> {
  if (!ch.solo) return null;
  const rules = scoringRules(ch);
  let baselineDays: { date: string; value: number }[] = [];
  if (ch.solo.kind === 'improve') {
    const def = metricDef(ch.metric);
    const rows = await localStore.mergedRows({
      from: addDays(ch.startDate, -ch.solo.baselineDays),
      to: addDays(ch.startDate, -1),
    });
    baselineDays = rows
      .filter((r) => r.metric === (def.source ?? ch.metric))
      .map((r) => ({ date: r.date, value: r.value }));
  }
  const mine = seriesOf(scores).find((s) => s.userId === ch.ownerUid)?.days ?? [];
  return soloProgress({
    solo: ch.solo,
    rules,
    days: mine,
    baselineDays,
    today: challengeToday(ch),
  });
}

function teamsFor(
  ch: ChallengeDoc,
  scores: ScoreDoc[],
  scoreOf: Map<string, number | null>,
): ChallengeTeam[] | null {
  if (!ch.teamScoring || !ch.teams) return null;
  const defs = Object.entries(ch.teams).sort((a, b) => a[1].position - b[1].position);
  const members = (teamId: string) => scores.filter((s) => s.teamId === teamId).map((s) => s.uid);
  const results = computeTeamScores(
    { mode: ch.teamScoring, scoring: ch.scoring, lowerIsBetter: ch.lowerIsBetter },
    defs.map(([id]) => ({ id, memberScores: members(id).map((u) => scoreOf.get(u) ?? null) })),
  );
  return defs
    .map(([id, t]) => {
      const r = results.find((x) => x.teamId === id)!;
      return {
        id,
        name: t.name,
        color: t.color,
        score: r.score,
        rank: r.rank,
        memberIds: members(id),
        position: t.position,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.position - b.position)
    .map(({ position: _p, ...team }) => team);
}

function stakeInfoFor(
  ch: ChallengeDoc,
  status: ChallengeStatus,
  teams: ChallengeTeam[] | null,
  standings: StandingRow[],
  viewer: string,
): StakeInfo | null {
  if (!ch.stake || ch.solo || status !== 'completed') return null;
  let winners: string[];
  let losers: string[];
  if (teams?.length) {
    const o = stakeOutcome(teams.map((t) => ({ id: t.id, rank: t.rank, score: t.score })));
    const members = (ids: string[]) =>
      teams.filter((t) => ids.includes(t.id)).flatMap((t) => t.memberIds);
    winners = members(o.winners);
    losers = members(o.losers);
  } else {
    ({ winners, losers } = stakeOutcome(
      standings.map((s) => ({ id: s.user.id, rank: s.rank, score: s.score })),
    ));
  }
  const byId = new Map(standings.map((s) => [s.user.id, s.user]));
  const named = (ids: string[]) => ids.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []));
  return {
    settledAt: ch.stakeSettledAt,
    owedBy: named(losers),
    owedTo: named(winners),
    canSettle: ch.ownerUid === viewer || winners.includes(viewer),
  };
}

export async function buildDetail(ch: ChallengeDoc, scores?: ScoreDoc[]): Promise<ChallengeDetail> {
  const { uid } = cloud();
  scores ??= await getScores(ch);
  const rules = scoringRules(ch);
  // Members who haven't published yet still show, with no score.
  const series = seriesOf(scores);
  for (const m of ch.members)
    if (!series.some((s) => s.userId === m)) series.push({ userId: m, days: [] });
  const computed = computeStandings(rules, series);
  const users = await getUsers([...ch.members, ...ch.invited]);
  const scoreOf = new Map(computed.map((s) => [s.userId, s.score]));
  const teams = teamsFor(ch, scores, scoreOf);
  const solo = await soloFor(ch, scores);
  const status = challengeStatus(ch);
  const def = metricDef(ch.metric);
  const scoreByUid = new Map(scores.map((s) => [s.uid, s]));

  const standings: StandingRow[] = computed.map((s) => ({
    user: users.get(s.userId) ?? publicUser(s.userId, null),
    rank: s.rank,
    score: s.score,
    progress: s.progress,
    reachedGoalOn: s.reachedGoalOn,
    todayValue: s.todayValue,
    state: 'joined',
    lastSyncedAt: scoreByUid.get(s.userId)?.updated ?? null,
    isMe: s.userId === uid,
    teamId: scoreByUid.get(s.userId)?.teamId ?? null,
  }));

  const mine = computed.find((s) => s.userId === uid);
  const myTeam = teams?.find((t) => t.memberIds.includes(uid));
  let myScore = mine?.score ?? null;
  if (solo && (solo.kind === 'improve' || solo.kind === 'streak')) myScore = solo.current;

  let gap: ChallengeSummary['gap'] = null;
  if (mine && mine.score != null) {
    const idx = computed.indexOf(mine);
    const ahead = computed
      .slice(0, idx)
      .reverse()
      .find((s) => s.score != null && s.rank < mine.rank);
    const behind = computed[idx + 1];
    const other = ahead ?? (behind && behind.score != null ? behind : undefined);
    if (other && other.score != null)
      gap = {
        user: users.get(other.userId) ?? publicUser(other.userId, null),
        amount: Math.abs(other.score - mine.score),
        ahead: !!ahead,
      };
  }
  const leader = computed[0];
  const today = challengeToday(ch);
  const myState = ch.members.includes(uid) ? 'joined' : ch.invited.includes(uid) ? 'invited' : null;

  return {
    id: ch.id,
    name: ch.name,
    metric: ch.metric,
    metricLabel: solo
      ? `${def.label} ${{ target: 'total', average: 'per day', streak: 'streak', improve: 'vs before' }[solo.kind]}`
      : metricTitle(def, ch.scoring),
    unit:
      solo?.valueKind === 'pct'
        ? '%'
        : solo?.valueKind === 'days'
          ? 'days'
          : def.unit === 'h'
            ? 'hm'
            : def.unit,
    decimals: solo?.valueKind === 'pct' ? 1 : solo?.valueKind === 'days' ? 0 : def.decimals,
    scoring: ch.scoring,
    goal: ch.goal,
    startDate: ch.startDate,
    endDate: ch.endDate,
    timezone: ch.timezone,
    status,
    participantCount: ch.members.length,
    myState,
    myRank: myTeam ? myTeam.rank : (mine?.rank ?? null),
    myScore,
    leader:
      leader && leader.score != null
        ? { user: users.get(leader.userId) ?? publicUser(leader.userId, null), score: leader.score }
        : null,
    gap,
    daysLeft:
      status === 'completed'
        ? 0
        : Math.max(daysBetween(maxDate(today, ch.startDate), ch.endDate) + 1, 0),
    createdBy: ch.ownerUid,
    visibility: 'private',
    featured: (await getPref<string | null>('featuredChallenge', null)) === ch.id,
    showEvents: ch.showEvents,
    solo,
    recurrence: ch.recurrence,
    seriesRound: ch.seriesRound,
    teamScoring: ch.teamScoring,
    stake: ch.stake,
    soloConfig: ch.solo,
    myParams: myState === 'joined' ? await myParams(ch.id) : null,
    lowerIsBetter: ch.lowerIsBetter,
    aggregate: ch.aggregate,
    standings,
    invited: ch.invited.map((id) => users.get(id) ?? publicUser(id, null)),
    rematchOf: ch.rematchOf,
    teams,
    myTeamId: scoreByUid.get(uid)?.teamId ?? null,
    series: null,
    stakeInfo: stakeInfoFor(ch, status, teams, standings, uid),
    rematchSeries: null,
  };
}

/** `challengeState/{id}`'s result, written by the Cloud Functions once a challenge is final. */
async function finalResults(id: string): Promise<{ uid: string; rank: number }[] | null> {
  const { db } = cloud();
  const snap = await getDoc(doc(db, 'challengeState', id)).catch(() => null);
  const r = snap?.data()?.results;
  return Array.isArray(r) ? (r as { uid: string; rank: number }[]) : null;
}

/**
 * Where a recurring challenge sits in its series: the rounds I can open (I'm in or invited to
 * them) and, once rounds have finished, the season table from their final results.
 */
async function seriesInfo(ch: ChallengeDoc, standings: StandingRow[]): Promise<SeriesInfo | null> {
  if (!ch.seriesId || ch.seriesRound == null) return null;
  const { db, uid } = cloud();
  const [joined, invited] = await Promise.all([
    getDocs(query(collection(db, 'challenges'), where('members', 'array-contains', uid))),
    getDocs(query(collection(db, 'challenges'), where('invited', 'array-contains', uid))),
  ]).catch(() => [null, null]);
  const rounds = new Map<string, ChallengeDoc>();
  for (const d of [...(joined?.docs ?? []), ...(invited?.docs ?? [])]) {
    const c = toChallenge(d.id, d.data());
    if (c.seriesId === ch.seriesId && c.seriesRound != null) rounds.set(c.id, c);
  }
  rounds.set(ch.id, ch);
  const link = (c: ChallengeDoc) => ({
    id: c.id,
    round: c.seriesRound!,
    startDate: c.startDate,
    endDate: c.endDate,
  });
  const sorted = [...rounds.values()].sort((a, b) => a.seriesRound! - b.seriesRound!);
  const finished = sorted.filter(
    (c) => c.members.includes(uid) && challengeStatus(c) === 'completed',
  );
  const tally = new Map<string, { wins: number; podiums: number; rounds: number }>();
  for (const c of finished) {
    const results = await finalResults(c.id);
    for (const r of results ?? []) {
      const t = tally.get(r.uid) ?? { wins: 0, podiums: 0, rounds: 0 };
      t.rounds++;
      if (r.rank === 1) t.wins++;
      if (r.rank <= 3) t.podiums++;
      tally.set(r.uid, t);
    }
  }
  const names = new Map(standings.map((s) => [s.user.id, s.user]));
  const missing = [...tally.keys()].filter((id) => !names.has(id));
  const more = missing.length ? await getUsers(missing) : new Map();
  return {
    round: ch.seriesRound,
    previous: sorted.filter((c) => c.seriesRound! < ch.seriesRound!).map(link),
    next: (() => {
      const n = sorted.find((c) => c.seriesRound === ch.seriesRound! + 1);
      return n ? link(n) : null;
    })(),
    season: [...tally.entries()]
      .map(([id, t]) => ({ user: names.get(id) ?? more.get(id) ?? publicUser(id, null), ...t }))
      .sort((a, b) => b.wins - a.wins || b.podiums - a.podiums || b.rounds - a.rounds),
  };
}

const ORDER: Record<ChallengeStatus, number> = { active: 0, upcoming: 1, completed: 2 };

/** Every challenge I'm in or invited to, as the list shows them. */
export async function listMine(): Promise<ChallengeDetail[]> {
  const { db, uid } = cloud();
  const [joined, invited] = await Promise.all([
    getDocs(query(collection(db, 'challenges'), where('members', 'array-contains', uid))),
    getDocs(query(collection(db, 'challenges'), where('invited', 'array-contains', uid))),
  ]);
  const docs = new Map<string, ChallengeDoc>();
  for (const d of [...joined.docs, ...invited.docs]) docs.set(d.id, toChallenge(d.id, d.data()));
  const list = await Promise.all([...docs.values()].map((ch) => buildDetail(ch)));
  return list.sort(
    (a, b) =>
      ORDER[a.status] - ORDER[b.status] ||
      (a.status === 'completed'
        ? b.endDate.localeCompare(a.endDate)
        : a.endDate.localeCompare(b.endDate)),
  );
}

/** Finished challenges I won (for personal bests and the profile). */
export async function challengesWon(): Promise<number> {
  const list = await listMine();
  return list.filter(
    (c) => c.status === 'completed' && !c.solo && c.myRank === 1 && c.myScore != null,
  ).length;
}

route('GET /api/challenges', async ({ query: q }) => {
  const status = q.get('status');
  const all = await listMine();
  return status ? all.filter((c) => c.status === status) : all;
});

route('GET /api/challenges/discover', () => ({ challenges: [], canJoin: false }));

route('POST /api/challenges', async ({ body }) => {
  const { db, uid, account } = cloud();
  const b = createChallengeSchema.parse(body);
  if (daysBetween(b.startDate, b.endDate) + 1 > MAX_DAYS)
    throw badRequest('Challenges can last at most a year');
  if (b.endDate < todayIn(b.timezone)) throw badRequest('That challenge would already be over');
  if (b.metric.startsWith('custom:')) throw badRequest('Custom metrics are not available yet.');
  const def = metricDef(b.metric);
  if (!def.scoring.includes(b.scoring) && !b.solo)
    throw badRequest(`${def.label} can't be won that way. Pick another way to win.`);
  if (!b.solo && needsHealthConsent(b.metric) && !b.shareHealth)
    throw Object.assign(
      badRequest(
        `Everyone in this challenge would see each other's ${def.label.toLowerCase()}. Confirm that to go ahead.`,
      ),
      { code: 'health_consent' },
    );
  let scoring = b.scoring;
  let goal = b.goal ?? null;
  if (b.solo) {
    if (b.inviteUserIds.length || b.teams || b.recurrence || b.stake)
      throw badRequest(
        'A solo challenge is just for you: no invites, teams, repeats or side bets.',
      );
    const kind = b.solo.kind;
    if (def.transform && kind !== 'target')
      throw badRequest(
        'That stat is already scored against your own starting point. Use "Hit a total" with it.',
      );
    if (kind === 'target' && def.aggregate === 'avg')
      throw badRequest(
        'A total only works for stats that add up (steps, distance…). Try a daily average.',
      );
    if (kind !== 'improve' && def.transform !== 'weight_goal' && !(goal && goal > 0))
      throw badRequest(
        kind === 'streak' ? 'Set the daily target to hit.' : 'Set the number to aim for.',
      );
    if (b.solo.kind === 'streak' && b.solo.days > daysBetween(b.startDate, b.endDate) + 1)
      throw badRequest('The streak is longer than the challenge.');
    scoring = soloScoring(kind);
    if (kind === 'improve') goal = null;
    if (def.transform === 'weight_goal') goal = 100;
  }
  const problem = validateRules({ scoring, aggregate: def.aggregate, goal });
  if (problem) throw badRequest(problem);
  const params = checkParams(b.metric, b.params);

  const ref = doc(collection(db, 'challenges'));
  const inviteCode = b.solo ? null : randomCode(8);
  const invitees = [...new Set(b.inviteUserIds)].filter((id) => id !== uid);
  const teams: Record<string, TeamDef> | null = b.teams
    ? Object.fromEntries(
        b.teams.teams.map((t, position) => [
          `t${position + 1}`,
          { name: t.name, color: t.color, position },
        ]),
      )
    : null;
  const myTeam = b.teams ? `t${(b.teams.myTeam ?? 0) + 1}` : null;
  const batch = writeBatch(db);
  batch.set(ref, {
    ownerUid: uid,
    members: [uid],
    invited: [],
    name: b.name,
    metric: b.metric,
    aggregate: def.aggregate,
    lowerIsBetter: def.lowerIsBetter,
    scoring,
    goal,
    startDate: b.startDate,
    endDate: b.endDate,
    timezone: b.timezone,
    stake: b.stake ?? null,
    stakeSettledAt: null,
    showEvents: b.showEvents,
    teamScoring: b.teams?.scoring ?? null,
    teams,
    recurrence: b.recurrence ?? null,
    seriesId: b.recurrence ? ref.id : null,
    seriesRound: b.recurrence ? 1 : null,
    inviteCode,
    solo: b.solo ?? null,
    rematchOf: null,
    created: serverTimestamp(),
    updated: serverTimestamp(),
  });
  if (inviteCode)
    batch.set(doc(db, 'challengeInvites', inviteCode), {
      challengeId: ref.id,
      ownerUid: uid,
      ownerName: account.displayName,
      name: b.name,
      metric: b.metric,
      scoring,
      startDate: b.startDate,
      endDate: b.endDate,
      stake: b.stake ?? null,
      created: serverTimestamp(),
    });
  await batch.commit();
  // After the challenge exists (the rules check membership on it): my score doc, then invites one
  // at a time (each must be a friend who lets me invite them).
  await setDoc(doc(db, 'challenges', ref.id, 'scores', uid), {
    daily: {},
    displayName: account.displayName,
    photoURL: account.photoURL,
    teamId: myTeam,
    updated: serverTimestamp(),
  });
  for (const id of invitees)
    await updateDoc(ref, { invited: arrayUnion(id), updated: serverTimestamp() }).catch(
      () => undefined,
    );
  await saveMyParams(ref.id, params);
  const { publishScores } = await import('./scores');
  await publishScores({ only: ref.id }).catch(() => undefined);
  return buildDetail(await getChallenge(ref.id));
});

route('GET /api/challenges/:id', async ({ params }) => {
  const ch = await getChallenge(params.id!);
  const detail = await buildDetail(ch);
  return { ...detail, series: await seriesInfo(ch, detail.standings) };
});

route('PATCH /api/challenges/:id', async ({ params, body }) => {
  const { db, uid } = cloud();
  const raw = (body ?? {}) as Record<string, unknown>;
  if ('startDate' in raw || 'endDate' in raw) throw badRequest(DATES_FIXED_MESSAGE);
  const b = updateChallengeSchema.parse(raw);
  const ch = await getChallenge(params.id!);
  if (ch.ownerUid !== uid) throw forbidden('Only the creator can change a challenge');
  if (challengeStatus(ch) === 'completed') throw badRequest('That challenge is over');
  if (b.stake !== undefined) {
    if (ch.solo && b.stake)
      throw badRequest('A side bet needs someone to lose to. Solo challenges cannot have one.');
    if (challengeStatus(ch) !== 'upcoming' && b.stake !== ch.stake)
      throw badRequest('The side bet can only be changed before the challenge starts.');
  }
  await updateDoc(doc(db, 'challenges', ch.id), {
    ...(b.name ? { name: b.name } : {}),
    ...(b.showEvents != null ? { showEvents: b.showEvents } : {}),
    ...(b.stake !== undefined ? { stake: b.stake, stakeSettledAt: null } : {}),
    ...(b.recurrence !== undefined ? { recurrence: b.recurrence } : {}),
    updated: serverTimestamp(),
  });
  return buildDetail(await getChallenge(ch.id));
});

route('GET /api/challenges/:id/progress', async ({ params }): Promise<ChallengeProgress> => {
  const { uid } = cloud();
  const ch = await getChallenge(params.id!);
  const scores = await getScores(ch);
  const rules = scoringRules(ch);
  const everyone = seriesOf(scores);
  const ranked = computeStandings(rules, everyone);
  const shown = new Set(ranked.slice(0, PROGRESS_LINES).map((s) => s.userId));
  if (everyone.some((p) => p.userId === uid)) shown.add(uid);
  const { dates, series } = progressSeries(
    rules,
    everyone.filter((p) => shown.has(p.userId)),
  );
  const users = await getUsers(shown);
  let target: number | null = null;
  let valueKind: ChallengeProgress['valueKind'] = 'metric';
  let toPct: ((v: number) => number) | null = null;
  if (ch.solo) {
    const sp = await soloFor(ch, scores);
    const g = soloGraph(ch.solo, ch.goal, sp?.baseline?.value ?? null);
    target = g.target;
    valueKind = g.valueKind;
    if (ch.solo.kind === 'improve' && sp?.baseline) {
      const base = sp.baseline.value;
      toPct = (v) => (v / base - 1) * 100;
    }
  }
  return {
    dates,
    series: ranked
      .filter((s) => shown.has(s.userId))
      .flatMap((s) => {
        const raw = series.find((x) => x.userId === s.userId)?.values;
        const values = raw && toPct ? raw.map((v) => (v == null ? null : toPct!(v))) : raw;
        const u = users.get(s.userId);
        return u && values ? [{ user: u, rank: s.rank, isMe: s.userId === uid, values }] : [];
      }),
    target,
    valueKind,
    lowerIsBetter: ch.solo?.kind === 'improve' ? ch.solo.direction === 'down' : ch.lowerIsBetter,
    truncated: everyone.length > shown.size,
    total: everyone.length,
  };
});

/** Accept or decline an invite. */
route('POST /api/challenges/:id/respond', async ({ params, body }) => {
  const { db, uid, account } = cloud();
  const b = respondChallengeSchema.parse(body);
  const ch = await getChallenge(params.id!);
  if (challengeStatus(ch) === 'completed') throw badRequest('That challenge is over');
  const ref = doc(db, 'challenges', ch.id);
  if (!b.accept) {
    if (ch.invited.includes(uid))
      await updateDoc(ref, { invited: arrayRemove(uid), updated: serverTimestamp() });
    return { ok: true };
  }
  const p = checkParams(ch.metric, b.params ?? (await myParams(ch.id)));
  await joinWith(ch, b.teamId, 'invite');
  await saveMyParams(ch.id, p);
  void account;
  const { publishScores } = await import('./scores');
  await publishScores({ only: ch.id }).catch(() => undefined);
  return buildDetail(await getChallenge(ch.id));
});

/** Join (from an invite link) or change my team / weight target. */
route('POST /api/challenges/:id/join', async ({ params, body }) => {
  const { uid } = cloud();
  const b = joinChallengeSchema.parse(body ?? {});
  const ch = await getChallenge(params.id!).catch(() => null);
  if (!ch) throw notFound('Challenge not found');
  if (challengeStatus(ch) === 'completed') throw badRequest('That challenge is over');
  const p = checkParams(ch.metric, b.params ?? (await myParams(ch.id)));
  const myScore = await getDoc(doc(cloud().db, 'challenges', ch.id, 'scores', uid)).catch(
    () => null,
  );
  if (!ch.members.includes(uid) || b.teamId || !myScore?.exists())
    await joinWith(ch, b.teamId, 'code');
  await saveMyParams(ch.id, p);
  const { publishScores } = await import('./scores');
  await publishScores({ only: ch.id }).catch(() => undefined);
  return buildDetail(await getChallenge(ch.id));
});

async function joinWith(ch: ChallengeDoc, wantedTeam: string | undefined, how: 'invite' | 'code') {
  const { db, uid, account } = cloud();
  let teamId: string | null = null;
  if (ch.teamScoring && ch.teams) {
    const current = ch.members.includes(uid)
      ? ((await getDoc(doc(db, 'challenges', ch.id, 'scores', uid))).data()?.teamId as
          string | null)
      : null;
    teamId = wantedTeam ?? current ?? null;
    if (!teamId || !ch.teams[teamId])
      throw Object.assign(badRequest('Pick a team to join.'), { code: 'needs_team' });
    if (challengeStatus(ch) !== 'upcoming' && current && teamId !== current)
      throw Object.assign(badRequest('Teams are locked once the challenge starts.'), {
        code: 'teams_locked',
      });
  }
  if (!ch.members.includes(uid)) {
    const ref = doc(db, 'challenges', ch.id);
    if (how === 'invite' && ch.invited.includes(uid))
      await updateDoc(ref, {
        members: arrayUnion(uid),
        invited: arrayRemove(uid),
        updated: serverTimestamp(),
      });
    else await updateDoc(ref, { members: arrayUnion(uid), updated: serverTimestamp() });
  }
  // Then my score doc (the rules want me to be a member first).
  await setDoc(
    doc(db, 'challenges', ch.id, 'scores', uid),
    {
      daily: {},
      displayName: account.displayName,
      photoURL: account.photoURL,
      teamId,
      updated: serverTimestamp(),
    },
    { merge: true },
  );
}

route('POST /api/challenges/:id/invite', async ({ params, body }) => {
  const { db, uid } = cloud();
  const userIds = ((body as { userIds?: string[] })?.userIds ?? []).filter(
    (x) => typeof x === 'string',
  );
  const ch = await getChallenge(params.id!);
  if (ch.solo) throw badRequest('A solo challenge is just for you.');
  if (!ch.members.includes(uid)) throw forbidden('Join the challenge first');
  if (challengeStatus(ch) === 'completed') throw badRequest('That challenge is over');
  const fresh = userIds.filter((id) => !ch.members.includes(id) && !ch.invited.includes(id));
  // One at a time: the rules check each invitee is a friend who allows challenge invites.
  for (const id of fresh)
    await updateDoc(doc(db, 'challenges', ch.id), {
      invited: arrayUnion(id),
      updated: serverTimestamp(),
    });
  return buildDetail(await getChallenge(ch.id));
});

route('POST /api/challenges/:id/leave', async ({ params }) => leave(params.id!));

async function leave(id: string) {
  const { db, uid } = cloud();
  const ch = await getChallenge(id);
  const ref = doc(db, 'challenges', id);
  if (ch.members.length <= 1 && ch.members[0] === uid) return removeChallenge(ch);
  await deleteDoc(doc(db, 'challenges', id, 'scores', uid)).catch(() => undefined);
  if (ch.members.includes(uid))
    await updateDoc(ref, { members: arrayRemove(uid), updated: serverTimestamp() });
  else if (ch.invited.includes(uid))
    await updateDoc(ref, { invited: arrayRemove(uid), updated: serverTimestamp() });
  await saveMyParams(id, null);
  return { ok: true };
}

async function removeChallenge(ch: ChallengeDoc) {
  const { db } = cloud();
  for (const sub of ['scores', 'events', 'feed'] as const) {
    const snap = await getDocs(collection(db, 'challenges', ch.id, sub)).catch(() => null);
    for (const d of snap?.docs ?? []) await deleteDoc(d.ref).catch(() => undefined);
  }
  if (ch.inviteCode)
    await deleteDoc(doc(db, 'challengeInvites', ch.inviteCode)).catch(() => undefined);
  await deleteDoc(doc(db, 'challenges', ch.id));
  await saveMyParams(ch.id, null);
  return { ok: true };
}

route('DELETE /api/challenges/:id', async ({ params }) => {
  const { uid } = cloud();
  const ch = await getChallenge(params.id!);
  if (ch.ownerUid !== uid) throw forbidden('Only the creator can delete a challenge');
  const others = ch.members.filter((m) => m !== uid);
  if (others.length) {
    if (challengeStatus(ch) !== 'upcoming')
      throw badRequest('Others have joined and it has started. Leave it instead.');
    throw badRequest('Others have joined. Leave it instead, or ask them to leave first.');
  }
  return removeChallenge(ch);
});

route('POST /api/challenges/:id/rematch', async ({ params }) => {
  const { uid } = cloud();
  const ch = await getChallenge(params.id!);
  if (challengeStatus(ch) !== 'completed')
    throw badRequest('Rematch is available once the challenge ends');
  const start = addDays(todayIn(ch.timezone), 1);
  const end = addDays(start, daysBetween(ch.startDate, ch.endDate));
  const scores = await getScores(ch);
  const myTeam = scores.find((s) => s.uid === uid)?.teamId ?? null;
  const { dispatch } = await import('./router');
  // Invites need friendship; people who aren't friends get the link instead.
  const { friendUids } = await import('./friends');
  const friends = new Set(await friendUids());
  const created = (await dispatch('POST', '/api/challenges', {
    name: rematchName(ch.name),
    metric: ch.metric,
    scoring: ch.scoring,
    goal: ch.solo ? ch.goal : ch.goal,
    startDate: start,
    endDate: end,
    timezone: ch.timezone,
    inviteUserIds: ch.members.filter((m) => m !== uid && friends.has(m)),
    showEvents: ch.showEvents,
    shareHealth: true,
    params: (await myParams(ch.id)) ?? undefined,
    ...(ch.solo ? { solo: ch.solo } : {}),
    ...(ch.stake ? { stake: ch.stake } : {}),
    ...(ch.teamScoring && ch.teams
      ? {
          teams: {
            scoring: ch.teamScoring,
            teams: Object.values(ch.teams)
              .sort((a, b) => a.position - b.position)
              .map((t) => ({ name: t.name, color: t.color })),
            myTeam: myTeam && ch.teams[myTeam] ? ch.teams[myTeam].position : 0,
          },
        }
      : {}),
  })) as ChallengeDetail;
  const { db } = cloud();
  await updateDoc(doc(db, 'challenges', created.id), {
    rematchOf: ch.id,
    updated: serverTimestamp(),
  }).catch(() => undefined);
  return { ...created, rematchOf: ch.id };
});

route('GET /api/challenges/:id/result', async ({ params }): Promise<ChallengeResult> => {
  const { uid } = cloud();
  const ch = await getChallenge(params.id!);
  const scores = await getScores(ch);
  const detail = await buildDetail(ch, scores);
  const rules = scoringRules(ch);
  const computed = computeStandings(rules, seriesOf(scores));
  const mineRow = detail.standings.find((s) => s.isMe);
  const myTeam = detail.teams?.find((t) => t.memberIds.includes(uid));
  const winnerRow = detail.standings.find((s) => s.rank === 1 && s.score != null);
  const mineDaily = scores.find((s) => s.uid === uid)?.daily ?? {};
  const counted = Object.entries(mineDaily)
    .filter(([d]) => d >= ch.startDate && d <= rules.asOf)
    .map(([, v]) => v);
  const bestDay = counted.length
    ? ch.lowerIsBetter
      ? Math.min(...counted)
      : Math.max(...counted)
    : null;
  return {
    challenge: detail,
    me: mineRow
      ? {
          rank: myTeam?.rank ?? mineRow.rank,
          score: mineRow.score,
          bestDay,
          daysWithData: computed.find((s) => s.userId === uid)?.daysWithData ?? 0,
        }
      : null,
    winner: winnerRow ? winnerRow.user : null,
  };
});

route('POST /api/challenges/:id/stake/settle', async ({ params, body }) => {
  const { db } = cloud();
  const settled = (body as { settled?: boolean })?.settled ?? true;
  const ch = await getChallenge(params.id!);
  const detail = await buildDetail(ch);
  if (!detail.stakeInfo?.canSettle) throw forbidden('Only the creator or a winner can settle it');
  await updateDoc(doc(db, 'challenges', ch.id), {
    stakeSettledAt: settled ? serverTimestamp() : null,
    updated: serverTimestamp(),
  });
  return buildDetail(await getChallenge(ch.id));
});

/** Move people between teams before the start (creator only): their own docs, so only before join. */
route('POST /api/challenges/:id/teams/shuffle', () => {
  throw badRequest(
    'Shuffling teams is not available yet. Each person picks a team when they join.',
  );
});

export type { PublicUser };

/**
 * Delete my Gauntlet data: challenges I created go for everyone, I leave the rest, and the account's
 * Gauntlet settings are removed. (The Cor925 account itself is deleted on cor925.com.)
 */
route('DELETE /api/me', async () => {
  if (!hasCloud()) return { ok: true };
  const { db, uid } = cloud();
  const [joined, invited] = await Promise.all([
    getDocs(query(collection(db, 'challenges'), where('members', 'array-contains', uid))),
    getDocs(query(collection(db, 'challenges'), where('invited', 'array-contains', uid))),
  ]);
  for (const d of [...joined.docs, ...invited.docs]) {
    const ch = toChallenge(d.id, d.data());
    if (ch.ownerUid === uid) await removeChallenge(ch).catch(() => leave(ch.id));
    else await leave(ch.id).catch(() => undefined);
  }
  // What the Cloud Functions delivered, and this account's push devices.
  for (const sub of ['inbox', 'devices']) {
    const snap = await getDocs(collection(db, 'users', uid, 'apps', 'gauntlet', sub)).catch(
      () => null,
    );
    for (const d of snap?.docs ?? []) await deleteDoc(d.ref).catch(() => undefined);
  }
  await deleteDoc(doc(db, 'users', uid, 'apps', 'gauntlet')).catch(() => undefined);
  return { ok: true };
});
