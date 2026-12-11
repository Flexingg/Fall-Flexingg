/**
 * The person's own account, settings and numbers: /api/me, today, day, trends, rings, wallpaper.
 * Their health numbers come from the on-device store only.
 */
import {
  addDays,
  applyHomeCardsOp,
  EMPTY_HOME_CARDS,
  type HomeCards,
  type HomeCardsOp,
  buildDay,
  buildOverview,
  buildRingsFromRows,
  buildToday,
  buildTrends,
  buildWallpaper,
  DAY_HISTORY_DAYS,
  displayDefaultsFor,
  healthAppName,
  initials,
  isDateString,
  personalBests,
  resolveDisplay,
  ringConfigSchema,
  ringsOf,
  statMeta,
  trendsNeedFrom,
  updateMeSchema,
  WALLPAPER_HISTORY_DAYS,
  type ChallengeSummary,
  type DayResponse,
  type MeUser,
  type RingConfig,
  type StatSourceResponse,
  type SyncResponse,
  type TodayResponse,
  type TrendRange,
  type TrendsOverview,
  type TrendsResponse,
  type UserSettings,
  type WallpaperResponse,
} from '@gauntlet/shared';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { badRequest } from '../apiError';
import { originFor } from '../hcOrigins';
import { deviceLocale, timezone } from '../platform';
import { storage } from '../storage';
import { account, ctx, localStore, today } from './ctx';
import { getPref, setPref } from './prefs';
import { route } from './router';

export const DEFAULT_SETTINGS: UserSettings = {
  shareWorkoutDetails: true,
  shareEvents: true,
  healthConnectSync: true,
  shareProfileStats: false,
  units: null,
  clock: null,
  locale: null,
  theme: null,
};

const LAST_SYNC_KEY = 'gauntlet.hc.lastSync';

export async function settings(): Promise<UserSettings> {
  return { ...DEFAULT_SETTINGS, ...(await getPref<Partial<UserSettings>>('settings', {})) };
}

export async function displayName(): Promise<string> {
  const a = account();
  return (await getPref<string | null>('displayName', null)) || a.displayName || 'You';
}

export async function me(): Promise<MeUser> {
  const a = account();
  const name = await displayName();
  return {
    id: a.uid,
    displayName: name,
    initials: initials(name),
    email: a.email,
    timezone,
    settings: await settings(),
    sparkyKeyStatus: 'active',
    visibility: 'private',
    handle: null,
    isAdmin: false,
    demo: false,
    deletionScheduledAt: null,
  };
}

export async function rings(): Promise<RingConfig> {
  try {
    return ringsOf(await getPref<unknown>('rings', null));
  } catch {
    return ringsOf(null);
  }
}

/** When Health Connect / HealthKit was last read (null before the first read). */
export async function lastSyncedAt(): Promise<string | null> {
  const raw = await storage.get(LAST_SYNC_KEY);
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? new Date(n).toISOString() : raw;
}

/** Which app counts for each stat, as the store's merge wants it. */
export async function priorities(): Promise<Record<string, readonly string[]>> {
  return getPref<Record<string, string[]>>('sourcePriority', {});
}

async function rows(from: string) {
  return localStore.mergedRows({ from, to: today(), priorities: await priorities() });
}

route('GET /api/me', () => me());

route('PATCH /api/me', async ({ body }) => {
  const parsed = updateMeSchema.parse(body);
  if (parsed.displayName) {
    await setPref('displayName', parsed.displayName);
    const a = account();
    if (a.cloud && ctx.db)
      void setDoc(
        doc(ctx.db, 'profiles', a.uid),
        { displayName: parsed.displayName, updated: serverTimestamp() },
        { merge: true },
      ).catch(() => undefined);
  }
  if (parsed.settings) {
    const next = { ...(await settings()) } as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed.settings)) if (v !== undefined) next[k] = v;
    await setPref('settings', next);
  }
  return me();
});

route('POST /api/me/sync', async (): Promise<SyncResponse> => {
  // The health read itself is started by the caller (lib/session.ts syncNow); this only answers.
  return { ok: true, changed: 0, pulling: [] };
});

export async function todayResponse(
  featured: ChallengeSummary | null = null,
): Promise<TodayResponse> {
  const d = today();
  const r = await rows(addDays(d, -1));
  return {
    ...buildToday(r, d),
    rings: buildRingsFromRows(await rings(), r, d),
    lastSyncedAt: await lastSyncedAt(),
    featured,
    hasSources: (await settings()).healthConnectSync || r.length > 0,
  };
}

route('GET /api/me/today', async () => {
  let featured: ChallengeSummary | null = null;
  if (ctx.account?.cloud) {
    try {
      const { listMine } = await import('./challenges');
      featured =
        (await listMine()).find((c) => c.status === 'active' && c.myState === 'joined') ?? null;
    } catch {
      /* offline: Today still shows the person's own numbers */
    }
  }
  return todayResponse(featured);
});

route('GET /api/me/rings', async () => ({ rings: await rings() }));
route('PUT /api/me/rings', async ({ body }) => {
  const next = ringConfigSchema.parse((body as { rings?: unknown })?.rings) as RingConfig;
  await setPref('rings', next);
  return { rings: next };
});

route('GET /api/me/day', async ({ query }): Promise<DayResponse> => {
  const t = today();
  const d = query.get('date') ?? t;
  if (!isDateString(d) || d > t || d < addDays(t, -DAY_HISTORY_DAYS))
    throw badRequest('That day is out of range');
  return buildDay({
    rows: await rows(addDays(t, -DAY_HISTORY_DAYS - 1)),
    date: d,
    today: t,
    config: await rings(),
  });
});

route('GET /api/me/wallpaper', async (): Promise<WallpaperResponse> => {
  const d = today();
  return buildWallpaper(await rows(addDays(d, -WALLPAPER_HISTORY_DAYS)), d, timezone);
});

route('GET /api/me/trends', async ({ query }): Promise<TrendsResponse> => {
  const range = (query.get('range') ?? 'week') as TrendRange;
  const metric = query.get('metric') ?? 'steps';
  const t = today();
  const all = await rows(addDays(t, -800));
  const { challengesWon } = await import('./challenges');
  return {
    ...buildTrends({
      rows: all.filter((r) => r.metric === metric && r.date >= trendsNeedFrom(range, t)),
      range,
      metric,
      today: t,
    }),
    rankHistory: null,
    personalBests: personalBests(
      all.filter((r) => r.metric === 'steps' || r.metric === 'distance'),
      {
        today: t,
        challengesWon: await challengesWon().catch(() => 0),
        display: resolveDisplay(await settings(), displayDefaultsFor(deviceLocale)),
      },
    ),
  };
});

route('GET /api/me/trends/overview', async ({ query }): Promise<TrendsOverview> => {
  const range = (query.get('range') ?? 'week') as TrendRange;
  const t = today();
  return buildOverview({ rows: await rows(trendsNeedFrom('month', t)), range, today: t });
});

/** Where one stat came from: the apps Health Connect says wrote it (kept on the phone). */
route('GET /api/me/day/stat', async ({ query }): Promise<StatSourceResponse> => {
  const date = query.get('date') ?? '';
  const metric = query.get('metric') ?? '';
  const t = today();
  const meta = statMeta(metric);
  if (!isDateString(date) || date > t || date < addDays(t, -DAY_HISTORY_DAYS))
    throw badRequest('That day is out of range');
  if (!meta) throw badRequest('That stat is not valid');
  const value =
    (await rows(date)).find((r) => r.date === date && r.metric === metric)?.value ?? null;
  const origin = await originFor(date, metric);
  const apps = (origin?.apps ?? [])
    .map((a) => ({ ...a, name: healthAppName(a.packageName, a.name) }))
    .sort((a, b) => b.value - a.value);
  return {
    date,
    metric,
    ...meta,
    value,
    source: value == null ? null : { key: 'health', label: 'Your phone' },
    rule: null,
    candidates: [],
    phone: origin
      ? { apps, counted: origin.counted, capped: origin.capped, reportedAt: origin.reportedAt }
      : null,
    overlap: apps.filter((a) => a.value > 0).length >= 2,
    updatedAt: null,
  };
});

route('GET /api/me/home-cards', () => getPref<HomeCards>('homeCards', EMPTY_HOME_CARDS));
route('POST /api/me/home-cards', async ({ body }) => {
  const next = applyHomeCardsOp(
    await getPref<HomeCards>('homeCards', EMPTY_HOME_CARDS),
    body as HomeCardsOp,
  );
  await setPref('homeCards', next);
  return next;
});
