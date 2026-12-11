/**
 * On-device daily metric store.
 *
 * Raw health records from Health Connect (Android) and Apple HealthKit (iOS) are turned into daily
 * values (see ingest.ts) and kept ONLY on this device. Several sources for the same (date, metric)
 * are never added together: the person's preferred source wins, otherwise the highest single value
 * (a watch and a phone count the same walk).
 *
 * Workouts are kept as individual sessions; the per-day workout metrics (count, active minutes,
 * longest run / ride, race-distance best times) are worked out from them when rows are read, so a
 * re-read day never counts a session twice.
 */
import { paceSpec, raceTimeSeconds, sportOf, type MetricRow } from '@gauntlet/shared';

export interface LocalMetricEntry {
  date: string;
  metric: string;
  value: number;
  source: string;
  updatedAt: number;
}

export interface LocalWorkoutEvent {
  id: string;
  date: string;
  label: string;
  /** Health Connect / HealthKit activity type, e.g. "running". */
  activityType?: string;
  sport?: string;
  startTime?: string;
  endTime?: string;
  durationMin?: number;
  distanceMeters?: number;
  calories?: number;
  source: string;
}

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string | null): Promise<void>;
}

const METRICS_KEY = 'gauntlet.local.metrics.v1';
const EVENTS_KEY = 'gauntlet.local.events.v1';
/** Days older than this are dropped (Trends and badges look back at most this far). */
export const KEEP_DAYS = 800;

interface PersistedMetrics {
  /** Keyed by `${date}|${metric}|${source}` so multiple sources can coexist. */
  entries: Record<string, LocalMetricEntry>;
}

interface PersistedEvents {
  events: Record<string, LocalWorkoutEvent>;
}

const entryKey = (date: string, metric: string, source: string) => `${date}|${metric}|${source}`;

/**
 * Pure multi-source merge: collapses per-source entries into one MetricRow per (date, metric).
 * If `priorities[metric]` lists preferred sources, the first present preferred source wins;
 * otherwise the highest value across sources wins (preventing double-counting watch + phone).
 */
export function mergeLocalEntries(
  entries: readonly LocalMetricEntry[],
  priorities: Record<string, readonly string[]> = {},
): MetricRow[] {
  const byBucket = new Map<string, LocalMetricEntry[]>();
  for (const e of entries) {
    if (!Number.isFinite(e.value)) continue;
    const k = `${e.date}|${e.metric}`;
    const list = byBucket.get(k);
    if (list) list.push(e);
    else byBucket.set(k, [e]);
  }

  const rows: MetricRow[] = [];
  for (const list of byBucket.values()) {
    const first = list[0];
    if (!first) continue;
    const order = priorities[first.metric] ?? [];
    let chosen: LocalMetricEntry | undefined;
    for (const pref of order) {
      const hit = list.find((x) => x.source === pref);
      if (hit) {
        chosen = hit;
        break;
      }
    }
    chosen ??= list.reduce((best, cur) =>
      cur.value > best.value || (cur.value === best.value && cur.updatedAt > best.updatedAt)
        ? cur
        : best,
    );
    rows.push({ date: chosen.date, metric: chosen.metric, value: chosen.value });
  }
  return sortRows(rows);
}

function sortRows(rows: MetricRow[]): MetricRow[] {
  return rows.sort((a, b) =>
    a.date === b.date ? a.metric.localeCompare(b.metric) : a.date.localeCompare(b.date),
  );
}

/** Slowest and fastest plausible speeds for an activity, in seconds per km. */
const PACE_BOUNDS: Record<string, [number, number]> = {
  run: [150, 1800],
  walk: [240, 3600],
  ride: [60, 1800],
  any: [60, 3600],
};

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Per-day workout metrics from individual sessions: how many, active minutes, the longest run and
 * ride, and (for each wanted `pace:` key) the quickest time over that distance.
 */
export function workoutRows(
  events: readonly LocalWorkoutEvent[],
  paces: readonly string[] = [],
): MetricRow[] {
  const byDay = new Map<string, LocalWorkoutEvent[]>();
  for (const e of events) {
    const list = byDay.get(e.date);
    if (list) list.push(e);
    else byDay.set(e.date, [e]);
  }
  const specs = paces
    .map((key) => ({ key, spec: paceSpec(key) }))
    .filter((x): x is { key: string; spec: NonNullable<ReturnType<typeof paceSpec>> } => !!x.spec);
  const rows: MetricRow[] = [];
  for (const [date, list] of byDay) {
    rows.push({ date, metric: 'workouts', value: list.length });
    const minutes = list.reduce((a, w) => a + (w.durationMin ?? 0), 0);
    if (minutes > 0)
      rows.push({ date, metric: 'active_minutes', value: round(Math.min(minutes, 1440)) });
    const efforts = list
      .map((w) => ({
        sport: w.sport ?? sportOf(w.activityType ?? w.label, 'cardio'),
        meters: w.distanceMeters ?? 0,
        seconds: (w.durationMin ?? 0) * 60,
      }))
      .filter((e) => e.meters > 0);
    for (const [metric, sport] of [
      ['longest_run', 'run'],
      ['longest_ride', 'ride'],
    ] as const) {
      const km = Math.max(
        0,
        ...efforts.filter((e) => e.sport === sport).map((e) => e.meters / 1000),
      );
      if (km > 0) rows.push({ date, metric, value: round(km) });
    }
    for (const { key, spec } of specs) {
      const [fast, slow] = PACE_BOUNDS[spec.sport] ?? PACE_BOUNDS.any!;
      const times = efforts
        .filter((e) => spec.sport === 'any' || e.sport === spec.sport)
        .filter((e) => e.seconds > 0)
        .filter((e) => {
          const pace = e.seconds / (e.meters / 1000);
          return pace >= fast && pace <= slow;
        })
        .map((e) => raceTimeSeconds(e.meters, e.seconds, spec.meters))
        .filter((x): x is number => x != null);
      if (times.length) rows.push({ date, metric: key, value: Math.min(...times) });
    }
  }
  return rows;
}

export class LocalHealthStore {
  private entries: Record<string, LocalMetricEntry> = {};
  private events: Record<string, LocalWorkoutEvent> = {};
  private loaded: Promise<void> | null = null;

  constructor(private readonly kv: KeyValueStore) {}

  load(): Promise<void> {
    this.loaded ??= (async () => {
      this.entries = parse<PersistedMetrics>(await this.kv.get(METRICS_KEY))?.entries ?? {};
      this.events = parse<PersistedEvents>(await this.kv.get(EVENTS_KEY))?.events ?? {};
    })();
    return this.loaded;
  }

  private async saveMetrics(): Promise<void> {
    await this.kv.set(
      METRICS_KEY,
      JSON.stringify({ entries: this.entries } satisfies PersistedMetrics),
    );
  }

  private async saveEvents(): Promise<void> {
    await this.kv.set(
      EVENTS_KEY,
      JSON.stringify({ events: this.events } satisfies PersistedEvents),
    );
  }

  async upsertMetrics(items: readonly LocalMetricEntry[]): Promise<void> {
    await this.load();
    if (items.length === 0) return;
    for (const item of items) {
      if (!Number.isFinite(item.value)) continue;
      this.entries[entryKey(item.date, item.metric, item.source)] = item;
    }
    await this.saveMetrics();
  }

  async upsertEvents(items: readonly LocalWorkoutEvent[]): Promise<void> {
    await this.load();
    if (items.length === 0) return;
    for (const item of items) this.events[item.id] = item;
    await this.saveEvents();
  }

  /** Forget the given metrics on the given days (a night deleted in Health Connect). */
  async removeMetrics(dates: readonly string[], metrics: readonly string[]): Promise<void> {
    await this.load();
    const d = new Set(dates);
    const m = new Set(metrics);
    let changed = false;
    for (const [k, e] of Object.entries(this.entries)) {
      if (d.has(e.date) && m.has(e.metric)) {
        delete this.entries[k];
        changed = true;
      }
    }
    if (changed) await this.saveMetrics();
  }

  /** Drop workouts in [from, to] that are not in `keepIds` (deleted at the source). */
  async replaceEventsIn(
    from: string,
    to: string,
    keep: readonly LocalWorkoutEvent[],
  ): Promise<void> {
    await this.load();
    for (const [id, e] of Object.entries(this.events))
      if (e.date >= from && e.date <= to) delete this.events[id];
    for (const e of keep) this.events[e.id] = e;
    await this.saveEvents();
  }

  /** Remove everything older than `cutoff` (YYYY-MM-DD). */
  async prune(cutoff: string): Promise<void> {
    await this.load();
    for (const [k, e] of Object.entries(this.entries)) if (e.date < cutoff) delete this.entries[k];
    for (const [k, e] of Object.entries(this.events)) if (e.date < cutoff) delete this.events[k];
    await Promise.all([this.saveMetrics(), this.saveEvents()]);
  }

  async rawEntries(opts: { from?: string; to?: string } = {}): Promise<LocalMetricEntry[]> {
    await this.load();
    return Object.values(this.entries).filter(
      (e) => (!opts.from || e.date >= opts.from) && (!opts.to || e.date <= opts.to),
    );
  }

  async mergedRows(
    opts: {
      from?: string;
      to?: string;
      priorities?: Record<string, readonly string[]>;
      /** `pace:` keys to work out from workouts. */
      paces?: readonly string[];
    } = {},
  ): Promise<MetricRow[]> {
    const list = await this.rawEntries(opts);
    const events = await this.listEvents(opts);
    return sortRows([
      ...mergeLocalEntries(list, opts.priorities),
      ...workoutRows(events, opts.paces),
    ]);
  }

  async listEvents(opts: { from?: string; to?: string } = {}): Promise<LocalWorkoutEvent[]> {
    await this.load();
    return Object.values(this.events)
      .filter((e) => (!opts.from || e.date >= opts.from) && (!opts.to || e.date <= opts.to))
      .sort((a, b) => (b.startTime ?? b.date).localeCompare(a.startTime ?? a.date));
  }

  async getEvent(id: string): Promise<LocalWorkoutEvent | null> {
    await this.load();
    return this.events[id] ?? null;
  }

  /** The latest day anything was recorded (null when nothing is stored yet). */
  async latestDate(): Promise<string | null> {
    await this.load();
    let best: string | null = null;
    for (const e of Object.values(this.entries)) if (!best || e.date > best) best = e.date;
    return best;
  }

  async clear(): Promise<void> {
    this.entries = {};
    this.events = {};
    this.loaded = Promise.resolve();
    await Promise.all([this.kv.set(METRICS_KEY, null), this.kv.set(EVENTS_KEY, null)]);
  }
}

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
