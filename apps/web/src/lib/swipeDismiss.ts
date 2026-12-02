/**
 * The maths of swiping a Today card away, kept apart from the screen so it can be tested: when a
 * touch counts as a sideways swipe (not a scroll), how far is far enough to dismiss one card, how
 * far dismisses them all, what counts as a fling, and how a pinned card pushes back.
 */

/** Finger travel before we decide whether this is a swipe or a scroll. */
export const AXIS_LOCK_PX = 10;
/** Let go past this share of the card's width and it is dismissed. */
export const DISMISS_FRACTION = 0.35;
/** Let go past this share of the screen's width and every card is dismissed. */
export const ALL_FRACTION = 0.75;
/** A flick this fast (pixels per millisecond) dismisses even a short swipe... */
export const FLING_PX_PER_MS = 0.6;
/** ...as long as it travelled at least this far, so a twitch doesn't count. */
export const FLING_MIN_PX = 24;
/** A pinned card never moves further than this, however hard you pull. */
export const PIN_RESIST_PX = 44;
/** How far a pinned card has to be pulled before it says "Pinned". */
export const PIN_HINT_PX = 14;

export type Axis = 'undecided' | 'x' | 'y';
/** How the swipe reads right now: nothing yet, one card, every card, or a pinned card refusing. */
export type SwipeZone = 'none' | 'one' | 'all' | 'pinned';
export type SwipeEnd = 'back' | 'dismiss' | 'all';

export interface SwipeSample {
  /** Time in ms. */
  t: number;
  /** Finger x. */
  x: number;
}

/** Sideways swipe or vertical scroll? Decided once the finger has moved AXIS_LOCK_PX. */
export function lockAxis(dx: number, dy: number): Axis {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < AXIS_LOCK_PX) return 'undecided';
  // Slightly favour scrolling, so a diagonal thumb stroke never grabs a card.
  return ax > ay * 1.2 ? 'x' : 'y';
}

/** A pull that gets harder and harder, never past `max`. Keeps the sign. */
export function rubberBand(dx: number, max = PIN_RESIST_PX): number {
  return Math.sign(dx) * max * (1 - Math.exp(-Math.abs(dx) / max));
}

/** Pixels per millisecond over the last `windowMs` of movement (signed); 0 with too little data. */
export function flingVelocity(samples: SwipeSample[], windowMs = 100): number {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  const first = samples.find((s) => last.t - s.t <= windowMs);
  if (!first || last.t - first.t < 8) return 0;
  return (last.x - first.x) / (last.t - first.t);
}

interface ZoneInput {
  /** How far the finger has moved sideways (signed). */
  dx: number;
  cardWidth: number;
  viewportWidth: number;
  pinned: boolean;
  /** More than one card could be dismissed, so "dismiss all" means something. */
  canAll: boolean;
}

/** What letting go right now would do, for the cue behind the card. */
export function swipeZone({ dx, cardWidth, viewportWidth, pinned, canAll }: ZoneInput): SwipeZone {
  const d = Math.abs(dx);
  if (pinned) return d >= PIN_HINT_PX ? 'pinned' : 'none';
  if (canAll && d >= viewportWidth * ALL_FRACTION) return 'all';
  if (d >= cardWidth * DISMISS_FRACTION) return 'one';
  return 'none';
}

/** What happens on release: spring back, dismiss this card, or dismiss every card. */
export function swipeEnd(input: ZoneInput & { velocity: number }): SwipeEnd {
  if (input.pinned) return 'back';
  const zone = swipeZone(input);
  if (zone === 'all') return 'all';
  if (zone === 'one') return 'dismiss';
  const flung =
    Math.abs(input.velocity) >= FLING_PX_PER_MS &&
    Math.abs(input.dx) >= FLING_MIN_PX &&
    Math.sign(input.velocity) === Math.sign(input.dx);
  return flung ? 'dismiss' : 'back';
}
