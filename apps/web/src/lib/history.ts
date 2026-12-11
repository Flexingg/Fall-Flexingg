/**
 * History import: reading Health Connect's older data into the phone's store. It runs in a small
 * store that lives outside any screen, so it keeps going if you navigate away.
 */
import type { HistoryStep } from '@gauntlet/shared';
import { useSyncExternalStore } from 'react';
import { importHealthConnectHistory } from './health';
import type { HistoryAccess } from './historyPlan';

export interface PhoneStep extends HistoryStep {
  source: 'health_connect';
}

export interface PhoneState {
  running: boolean;
  steps: PhoneStep[];
  /** A line to show when it ended (Health Connect found nothing older, and why). */
  message: string | null;
  cancelled: boolean;
}

let state: PhoneState = { running: false, steps: [], message: null, cancelled: false };
let abort: AbortController | null = null;
const listeners = new Set<() => void>();
const set = (next: Partial<PhoneState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const patchStep = (source: string, patch: Partial<PhoneStep>) =>
  set({ steps: state.steps.map((s) => (s.source === source ? { ...s, ...patch } : s)) });

export const usePhoneImport = (): PhoneState =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

export const cancelPhoneImport = () => abort?.abort();

const HC_NOTE =
  'Runs on this phone, so keep the app open until it finishes. It carries on where it stopped if you close it.';

/**
 * Run the phone's part of an import. Resolves true if it ran to the end (or as far as it could),
 * false if the person cancelled.
 */
export async function runPhoneImport(opts: {
  days: number;
  healthConnect: boolean;
}): Promise<boolean> {
  const total = opts.days + 1;
  const base = (source: PhoneStep['source'], label: string, note: string | null): PhoneStep => ({
    source,
    label,
    state: 'waiting',
    doneDays: 0,
    totalDays: total,
    error: null,
    note,
  });
  abort = new AbortController();
  const { signal } = abort;
  set({
    running: true,
    cancelled: false,
    message: null,
    steps: [
      ...(opts.healthConnect
        ? [base('health_connect', 'Health Connect on this phone', HC_NOTE)]
        : []),
    ],
  });
  try {
    if (opts.healthConnect) {
      patchStep('health_connect', { state: 'running' });
      try {
        const r = await importHealthConnectHistory(
          opts.days,
          (p) => patchStep('health_connect', { doneDays: p.doneDays, totalDays: p.totalDays }),
          signal,
        );
        patchStep('health_connect', {
          state: r.reason === 'cancelled' ? 'cancelled' : 'done',
          ...(r.reason === 'done' ? { doneDays: total } : {}),
          error: healthConnectNote(r.reason, r.access, r.oldestWithData, r.records),
        });
      } catch (err) {
        patchStep('health_connect', { state: 'failed', error: (err as Error).message });
      }
    }
  } finally {
    set({ running: false, cancelled: signal.aborted });
    abort = null;
  }
  return !signal.aborted;
}

/** What to tell the person about how far Health Connect went. */
export function healthConnectNote(
  reason: 'done' | 'cancelled' | 'ran_dry',
  access: HistoryAccess,
  oldest: string | null,
  records: number,
): string | null {
  if (reason === 'cancelled') return null;
  if (!records) {
    return access === 'granted'
      ? 'Health Connect has nothing in that time.'
      : 'Health Connect gave nothing older than 30 days. Allow “past data” for Gauntlet in Health Connect settings, then try again.';
  }
  if (reason === 'ran_dry') {
    const since = oldest ? ` Found data back to ${oldest}.` : '';
    return access === 'granted'
      ? `Nothing older turned up.${since}`
      : `Health Connect stopped at about 30 days, which is its limit until you allow “past data”.${since}`;
  }
  return null;
}

/** Test hook: put the store back to idle. */
export function resetPhoneImport() {
  abort = null;
  set({ running: false, steps: [], message: null, cancelled: false });
}
