/**
 * Getting fresh numbers in. Two ways, both through here:
 *  - "Sync now" (Today, Data sources) and pull-to-refresh: read Health Connect / Apple Health into
 *    the phone's store now, then share today's challenge scores.
 *  - Coming back to the app or tab after a while: a quick re-read of friends' scores.
 */
import type { SyncResponse } from '@gauntlet/shared';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { useAuth } from './auth';
import { isNative } from './platform';
import { syncNow } from './session';
import { toast } from '../components/ui';
import { invalidateSyncedData } from './syncedData';

/** A sync's result, plus whether reading the phone's health data failed (so it isn't "Up to date"). */
export type SyncOutcome = SyncResponse & { healthConnectFailed?: boolean };

let syncing: Promise<SyncOutcome> | null = null;
const listeners = new Set<(busy: boolean) => void>();
const setBusy = (b: boolean) => listeners.forEach((fn) => fn(b));
/** Coming back to the app re-reads at most this often. */
const AUTO_EVERY_MS = 5 * 60_000;

/** Run a full sync (shared, so a second tap while one is running just waits for it). */
export async function syncEverything(
  qc: QueryClient,
  opts: { healthConnect: boolean },
): Promise<SyncOutcome> {
  if (!syncing) {
    setBusy(true);
    syncing = (async () => {
      let healthConnectFailed = false;
      let r: SyncResponse = { ok: true, changed: 0, pulling: [] };
      try {
        r = await syncNow({ healthConnect: opts.healthConnect });
      } catch {
        healthConnectFailed = true;
        // Still share scores from what the phone already has.
        r = await syncNow({ healthConnect: false });
      }
      await invalidateSyncedData(qc);
      return { ...r, healthConnectFailed };
    })().finally(() => {
      syncing = null;
      setBusy(false);
    });
  }
  return syncing;
}

/** A plain-words summary of a sync, for a toast. */
export function describeSync(r: SyncOutcome): string {
  if (r.healthConnectFailed)
    return isNative
      ? 'Couldn’t read your phone’s health data. Try again in a minute.'
      : 'Couldn’t reach Gauntlet. Try again in a minute.';
  if (!r.ok) return 'Couldn’t reach Gauntlet. Try again in a minute.';
  return r.changed
    ? `Updated ${r.changed} ${r.changed === 1 ? 'number' : 'numbers'}.`
    : 'Up to date.';
}

/** The sync button's state and action, shared by every screen that shows one. */
export function useSyncNow() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [busy, setLocal] = useState(!!syncing);
  useEffect(() => {
    listeners.add(setLocal);
    return () => {
      listeners.delete(setLocal);
    };
  }, []);
  const sync = useCallback(
    async (quiet = false) => {
      try {
        const r = await syncEverything(qc, {
          healthConnect: !!user?.settings.healthConnectSync,
        });
        if (!quiet) toast(describeSync(r));
        return r;
      } catch (err) {
        if (!quiet) toast(err instanceof Error ? err.message : 'Sync failed');
        return null;
      }
    },
    [qc, user?.settings.healthConnectSync],
  );
  return { busy, sync };
}

/** Re-read quietly when the app or tab comes back after a while (mounted once, signed in). */
export function AutoRefresh() {
  const qc = useQueryClient();
  const { status } = useAuth();
  const last = useRef(Date.now());
  useEffect(() => {
    if (status !== 'signedIn') return;
    const maybe = () => {
      if (document.visibilityState === 'hidden' || syncing) return;
      if (Date.now() - last.current < AUTO_EVERY_MS) return;
      last.current = Date.now();
      void invalidateSyncedData(qc).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', maybe);
    const sub = isNative ? CapApp.addListener('resume', maybe) : null;
    return () => {
      document.removeEventListener('visibilitychange', maybe);
      sub?.then((h) => h.remove());
    };
  }, [status, qc]);
  return null;
}
