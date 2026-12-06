/**
 * On-device daily metric store for the Cor925 store build of Gauntlet.
 *
 * Raw health records from Health Connect (Android), Apple HealthKit (iOS), and Salt
 * (users/{uid}/apps/salt) are normalized and persisted ONLY on the user's device.
 * Multi-source deduplication follows Gauntlet's rule: sources for the same (date, metric)
 * are never summed — either the user's preferred source wins, or the highest single source wins.
 */
import type { MetricRow } from '@gauntlet/shared';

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
  sport?: string;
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

interface PersistedMetrics {
  /** Keyed by `${date}|${metric}|${source}` so multiple sources can coexist cleanly. */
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
    const metric = first.metric;
    const order = priorities[metric] ?? [];
    let chosen: LocalMetricEntry | undefined;
    for (const pref of order) {
      const hit = list.find((x) => x.source === pref);
      if (hit) {
        chosen = hit;
        break;
      }
    }
    if (!chosen) {
      chosen = list.reduce((best, cur) =>
        cur.value > best.value || (cur.value === best.value && cur.updatedAt > best.updatedAt)
          ? cur
          : best,
      );
    }
    rows.push({ date: chosen.date, metric: chosen.metric, value: chosen.value });
  }

  rows.sort((a, b) => (a.date === b.date ? a.metric.localeCompare(b.metric) : a.date.localeCompare(b.date)));
  return rows;
}

export class LocalHealthStore {
  private entries: Record<string, LocalMetricEntry> = {};
  private events: Record<string, LocalWorkoutEvent> = {};
  private loaded = false;

  constructor(private readonly kv: KeyValueStore) {}

  async load(): Promise<void> {
    if (this.loaded) return;
    const rawMetrics = await this.kv.get(METRICS_KEY);
    if (rawMetrics) {
      try {
        const parsed = JSON.parse(rawMetrics) as PersistedMetrics;
        if (parsed && typeof parsed.entries === 'object' && parsed.entries) {
          this.entries = parsed.entries;
        }
      } catch {
        this.entries = {};
      }
    }
    const rawEvents = await this.kv.get(EVENTS_KEY);
    if (rawEvents) {
      try {
        const parsed = JSON.parse(rawEvents) as PersistedEvents;
        if (parsed && typeof parsed.events === 'object' && parsed.events) {
          this.events = parsed.events;
        }
      } catch {
        this.events = {};
      }
    }
    this.loaded = true;
  }

  private async saveMetrics(): Promise<void> {
    await this.kv.set(METRICS_KEY, JSON.stringify({ entries: this.entries } satisfies PersistedMetrics));
  }

  private async saveEvents(): Promise<void> {
    await this.kv.set(EVENTS_KEY, JSON.stringify({ events: this.events } satisfies PersistedEvents));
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
    for (const item of items) {
      this.events[item.id] = item;
    }
    await this.saveEvents();
  }

  async mergedRows(
    opts: {
      from?: string;
      to?: string;
      priorities?: Record<string, readonly string[]>;
    } = {},
  ): Promise<MetricRow[]> {
    await this.load();
    const list = Object.values(this.entries).filter(
      (e) => (!opts.from || e.date >= opts.from) && (!opts.to || e.date <= opts.to),
    );
    return mergeLocalEntries(list, opts.priorities);
  }

  async listEvents(opts: { from?: string; to?: string } = {}): Promise<LocalWorkoutEvent[]> {
    await this.load();
    return Object.values(this.events)
      .filter((e) => (!opts.from || e.date >= opts.from) && (!opts.to || e.date <= opts.to))
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  async clear(): Promise<void> {
    this.entries = {};
    this.events = {};
    this.loaded = true;
    await Promise.all([this.kv.set(METRICS_KEY, null), this.kv.set(EVENTS_KEY, null)]);
  }
}
