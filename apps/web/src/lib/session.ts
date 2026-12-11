/**
 * Where the phone's health reads go, and the few account-wide actions screens call directly.
 * Everything stays on this device; only challenge scores are published (see local/scores.ts).
 */
import {
  addDays,
  todayIn,
  type HcAppsResponse,
  type HcOrigin,
  type MeUser,
  type SleepDaysBody,
  type SyncResponse,
  type UserSettings,
} from '@gauntlet/shared';
import { patch } from './api';
import { HC_APP_ORDER_KEY, loadHcAppOrder } from './hcAppOrder';
import { HC_ORIGINS_KEY, saveOrigins } from './hcOrigins';
import { recordsToLocal, SLEEP_METRICS } from './localHealth/ingest';
import { localStore } from './local/ctx';
import { clearPrefs } from './local/prefs';
import { isNative, timezone } from './platform';
import { storage } from './storage';
import { publishWallpaper } from './wallpaper';

/** Signed out: forget this device's copy of the person's data. */
export async function clearStored() {
  await Promise.all([
    localStore.clear(),
    clearPrefs(),
    storage.set(HC_APP_ORDER_KEY, null),
    storage.set(HC_ORIGINS_KEY, null),
    storage.set('gauntlet.hc.lastSync', null),
    storage.set('gauntlet.hc.plan', null),
    storage.set('gauntlet.hc.sent', null),
    // Signed out: the live wallpaper goes back to an empty galaxy.
    publishWallpaper(null),
  ]);
}

/**
 * Pull fresh data now: read Health Connect / HealthKit again and publish challenge scores.
 */
export async function syncNow(opts: { healthConnect?: boolean } = {}): Promise<SyncResponse> {
  let changed = 0;
  if (isNative && opts.healthConnect !== false) {
    const { syncHealthConnect } = await import('./health');
    changed = await syncHealthConnect();
  }
  const { publishScores } = await import('./local/scores');
  await publishScores().catch(() => undefined);
  return { ok: true, changed, pulling: [] };
}

/** Save profile settings. */
export async function updateSettings(settings: Partial<UserSettings>): Promise<MeUser> {
  return patch<MeUser>('/api/me', { settings });
}

/** Health Connect / HealthKit records into the on-device store. */
export async function sendHealthRecords(records: Record<string, unknown>[]): Promise<void> {
  const { metrics, workouts } = recordsToLocal(records as never);
  await localStore.upsertMetrics(metrics);
  await localStore.upsertEvents(workouts);
}

/**
 * The phone read every night of a range: forget nights it no longer has (deleted at the source).
 */
export async function sendSleepDays(note: SleepDaysBody): Promise<void> {
  const keep = new Set(note.dates);
  const gone: string[] = [];
  for (let d = note.from; d <= note.to; d = addDays(d, 1)) if (!keep.has(d)) gone.push(d);
  if (gone.length) await localStore.removeMetrics(gone, SLEEP_METRICS);
}

/** Which Health Connect apps count for each stat (chosen on the phone; see hcAppOrder.ts). */
export async function hcApps(): Promise<HcAppsResponse> {
  try {
    return { order: await loadHcAppOrder(), seen: {} };
  } catch {
    return { order: {}, seen: {} };
  }
}

/** Which Health Connect apps wrote each day's data, kept on the phone for the "where from" sheet. */
export async function sendHealthOrigins(origins: HcOrigin[]): Promise<void> {
  const today = todayIn(timezone);
  if (origins.length) await saveOrigins(origins, today);
}
