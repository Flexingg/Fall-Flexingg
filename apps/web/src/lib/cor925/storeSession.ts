/**
 * Active Cor925 store-build session & local query adapter.
 *
 * Powers Today, Trends, Wallpaper, and Health Connect sync 100% locally via `LocalHealthStore`
 * and `@gauntlet/shared` — whether the user is signed in to Cor925 (Google/Apple) or using
 * local-only mode without an account.
 */
import { Health } from '@capgo/capacitor-health';
import {
  addDays,
  buildOverview,
  buildRingsFromRows,
  buildToday,
  buildTrends,
  buildWallpaper,
  displayDefaultsFor,
  initials,
  personalBests,
  resolveDisplay,
  ringsOf,
  todayIn,
  type MeUser,
  type MetricKey,
  type TodayResponse,
  type TrendRange,
  type TrendsOverview,
  type TrendsResponse,
  type WallpaperResponse,
} from '@gauntlet/shared';
import type { Firestore } from 'firebase/firestore';
import { STORE_READ_TYPES } from '../healthRecords';
import { LocalHealthStore, type LocalMetricEntry } from '../localHealth/store';
import { deviceLocale, isNative, timezone } from '../platform';
import { storage } from '../storage';
import { Cor925Backend } from './Cor925Backend';

const LOCAL_PROFILE_KEY = 'gauntlet.cor925.profile.v1';

export interface StoredCor925Profile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  /** True when signed into Firebase (Cor925 account); false in local-only offline mode. */
  cloud: boolean;
}

export const localHealthStore = new LocalHealthStore(storage);

export const cor925State: {
  profile: StoredCor925Profile | null;
  backend: Cor925Backend | null;
  db: Firestore | null;
} = {
  profile: null,
  backend: null,
  db: null,
};

export async function loadCor925Profile(): Promise<StoredCor925Profile | null> {
  const raw = await storage.get(LOCAL_PROFILE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredCor925Profile;
  } catch {
    return null;
  }
}

export async function saveCor925Profile(profile: StoredCor925Profile | null): Promise<void> {
  cor925State.profile = profile;
  await storage.set(LOCAL_PROFILE_KEY, profile ? JSON.stringify(profile) : null);
}

export function buildLocalMeUser(profile: StoredCor925Profile): MeUser {
  const name = profile.displayName || 'You';
  return {
    id: profile.uid,
    email: profile.email || 'local@device',
    displayName: name,
    initials: initials(name),
    timezone,
    sparkyKeyStatus: 'active',
    isAdmin: false,
    demo: false,
    visibility: 'private',
    handle: null,
    deletionScheduledAt: null,
    settings: {
      shareWorkoutDetails: false,
      shareEvents: false,
      healthConnectSync: true,
      shareProfileStats: false,
      units: null,
      clock: null,
      locale: null,
    },
  };
}

export async function localToday(): Promise<TodayResponse> {
  const today = todayIn(timezone);
  const rows = await localHealthStore.mergedRows({ from: addDays(today, -365), to: today });
  return {
    ...buildToday(rows, today),
    rings: buildRingsFromRows(ringsOf(null), rows, today),
    lastSyncedAt: new Date().toISOString(),
    featured: null,
    hasSources: true,
  };
}

export async function localTrends(range: TrendRange, metric: MetricKey): Promise<TrendsResponse> {
  const today = todayIn(timezone);
  const rows = await localHealthStore.mergedRows({ from: addDays(today, -120), to: today });
  return {
    ...buildTrends({ rows, range, metric, today }),
    rankHistory: null,
    personalBests: personalBests(rows, {
      today,
      display: resolveDisplay(null, displayDefaultsFor(deviceLocale)),
    }),
  };
}

export async function localTrendsOverview(range: TrendRange): Promise<TrendsOverview> {
  const today = todayIn(timezone);
  const rows = await localHealthStore.mergedRows({ from: addDays(today, -120), to: today });
  return buildOverview({ rows, range, today });
}

export async function localWallpaper(): Promise<WallpaperResponse> {
  const today = todayIn(timezone);
  const rows = await localHealthStore.mergedRows({ from: addDays(today, -60), to: today });
  return buildWallpaper(rows, today, timezone);
}

/**
 * Request only the 12 trimmed `STORE_READ_TYPES` from Health Connect (Android) / HealthKit (iOS)
 * and pull the last `days` of daily totals straight into `LocalHealthStore` (zero server!).
 */
export async function syncLocalHealthConnect(days = 14): Promise<{ synced: number }> {
  if (!isNative) return { synced: 0 };

  const avail = await Health.isAvailable();
  if (!avail.available) throw new Error(avail.reason || 'Health Connect is not available.');

  await Health.requestAuthorization({ read: STORE_READ_TYPES, write: [] });

  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const startDate = start.toISOString();
  const endDate = now.toISOString();
  const ts = Date.now();
  const entries: LocalMetricEntry[] = [];

  const aggMap: { type: 'steps' | 'distance' | 'calories' | 'flightsClimbed'; metric: string; scale?: number }[] = [
    { type: 'steps', metric: 'steps' },
    { type: 'distance', metric: 'distance', scale: 0.001 }, // meters -> km
    { type: 'calories', metric: 'active_calories' },
    { type: 'flightsClimbed', metric: 'floors' },
  ];

  for (const item of aggMap) {
    try {
      const res = await Health.queryAggregated({
        dataType: item.type,
        startDate,
        endDate,
        bucket: 'day',
        aggregation: 'sum',
      });
      for (const s of res.samples ?? []) {
        const day = s.startDate?.slice(0, 10);
        if (!day || !Number.isFinite(s.value) || s.value <= 0) continue;
        entries.push({
          date: day,
          metric: item.metric,
          value: Number((s.value * (item.scale ?? 1)).toFixed(2)),
          source: 'health_hub',
          updatedAt: ts,
        });
      }
    } catch {
      // User may have declined this individual permission; continue with allowed types.
    }
  }

  await localHealthStore.upsertMetrics(entries);
  return { synced: entries.length };
}
