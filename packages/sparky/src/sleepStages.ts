/**
 * Per-night sleep stage figures (deep, light, REM, awake time, time to fall asleep, efficiency)
 * worked out from a sleep entry's stored stages. Only nights with real stage data count: the phone
 * sends one made-up whole-session 'light' stage when a tracker gave no stages (see
 * apps/web/src/lib/sleepSessions.ts), and a night like that says nothing about deep sleep, so it
 * has no stage figures at all (a night whose only stages are 'light' is treated the same way).
 */
import type { SleepStageRow } from './client.js';

export interface NightStages {
  deepSeconds: number;
  lightSeconds: number;
  remSeconds: number;
  awakeSeconds: number;
  asleepSeconds: number;
  /** Time in bed: bedtime to wake time when known, else the span the stages cover. */
  inBedSeconds: number;
  /** Minutes from getting into bed to the first sleep stage; null when the tracker doesn't say. */
  latencyMinutes: number | null;
}

type Kind = 'deep' | 'light' | 'rem' | 'awake';
const KIND: Record<string, Kind> = {
  deep: 'deep',
  light: 'light',
  core: 'light',
  asleep: 'light',
  rem: 'rem',
  awake: 'awake',
};
/** A wait longer than this is two sleeps, not trouble nodding off. */
const MAX_LATENCY_MIN = 240;

interface Span {
  kind: Kind;
  start: number;
  end: number;
}

function spansOf(stages: SleepStageRow[] | null | undefined): Span[] {
  const out: Span[] = [];
  for (const st of stages ?? []) {
    const kind = KIND[(st.stage_type ?? '').toLowerCase()];
    const start = Date.parse(st.start_time ?? '');
    const end = Date.parse(st.end_time ?? '');
    if (kind && Number.isFinite(start) && Number.isFinite(end) && end > start)
      out.push({ kind, start, end });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Stage figures for one sleep entry, or null when it has no real stage data. */
export function nightStages(
  stages: SleepStageRow[] | null | undefined,
  entry: {
    bedtime?: string | null;
    wake_time?: string | null;
    duration_in_seconds?: number | null;
  },
): NightStages | null {
  const spans = spansOf(stages);
  // Deep, REM or awake time must be labelled: light-only is the placeholder (or a tracker that
  // cannot tell the stages apart), and would make "no deep sleep" look like a real zero.
  if (!spans.some((s) => s.kind !== 'light')) return null;

  // Overlapping stages count once: each moment belongs to the first stage that covers it.
  const secs: Record<Kind, number> = { deep: 0, light: 0, rem: 0, awake: 0 };
  let cursor = -Infinity;
  for (const s of spans) {
    const from = Math.max(s.start, cursor);
    if (s.end > from) {
      secs[s.kind] += (s.end - from) / 1000;
      cursor = s.end;
    }
  }
  const asleep = secs.deep + secs.light + secs.rem;
  if (asleep <= 0) return null;

  const bed = Date.parse(entry.bedtime ?? '');
  const wake = Date.parse(entry.wake_time ?? '');
  const first = spans[0]!.start;
  const last = Math.max(...spans.map((s) => s.end));
  const hasSpan = Number.isFinite(bed) && Number.isFinite(wake) && wake > bed;
  const inBed = hasSpan
    ? (wake - bed) / 1000
    : entry.duration_in_seconds && entry.duration_in_seconds > 0
      ? entry.duration_in_seconds
      : (last - first) / 1000;

  // Falling asleep: from bedtime (else the first thing the tracker recorded) to the first sleep
  // stage. Zero means the tracker simply started at sleep onset, which is "not recorded", not "instant".
  const sleepStart = Math.min(...spans.filter((s) => s.kind !== 'awake').map((s) => s.start));
  const from = Number.isFinite(bed) ? Math.min(bed, first) : first;
  const latency = (sleepStart - from) / 60_000;
  return {
    deepSeconds: secs.deep,
    lightSeconds: secs.light,
    remSeconds: secs.rem,
    awakeSeconds: secs.awake,
    asleepSeconds: asleep,
    inBedSeconds: Math.max(inBed, asleep),
    latencyMinutes: latency >= 1 && latency <= MAX_LATENCY_MIN ? latency : null,
  };
}

/** One night from several entries (a night and a nap): times add up, latency is the main sleep's. */
export function combineNights(parts: NightStages[]): NightStages | null {
  if (!parts.length) return null;
  const main = parts.reduce((a, b) => (b.asleepSeconds > a.asleepSeconds ? b : a));
  const sum = (k: keyof NightStages) => parts.reduce((a, p) => a + (p[k] as number), 0);
  return {
    deepSeconds: sum('deepSeconds'),
    lightSeconds: sum('lightSeconds'),
    remSeconds: sum('remSeconds'),
    awakeSeconds: sum('awakeSeconds'),
    asleepSeconds: sum('asleepSeconds'),
    inBedSeconds: sum('inBedSeconds'),
    latencyMinutes: main.latencyMinutes,
  };
}

/** Time asleep as a share of time in bed, 0-100. */
export const sleepEfficiency = (n: NightStages): number =>
  Math.min(100, (n.asleepSeconds / Math.max(n.inBedSeconds, 1)) * 100);
