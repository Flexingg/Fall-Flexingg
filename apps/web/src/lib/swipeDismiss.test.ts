import { describe, expect, it } from 'vitest';
import {
  AXIS_LOCK_PX,
  flingVelocity,
  lockAxis,
  PIN_RESIST_PX,
  rubberBand,
  swipeEnd,
  swipeZone,
} from './swipeDismiss';

const base = { cardWidth: 340, viewportWidth: 400, pinned: false, canAll: true };

describe('lockAxis', () => {
  it('waits until the finger has moved a little', () => {
    expect(lockAxis(AXIS_LOCK_PX - 1, 2)).toBe('undecided');
  });
  it('calls a mostly sideways move a swipe and a mostly vertical one a scroll', () => {
    expect(lockAxis(14, 3)).toBe('x');
    expect(lockAxis(-14, 3)).toBe('x');
    expect(lockAxis(3, 14)).toBe('y');
    expect(lockAxis(12, 12)).toBe('y');
  });
});

describe('rubberBand', () => {
  it('follows at first, then resists, never passing the limit', () => {
    expect(rubberBand(0)).toBe(0);
    expect(rubberBand(10)).toBeGreaterThan(8);
    expect(rubberBand(10)).toBeLessThan(10);
    expect(rubberBand(1000)).toBeLessThanOrEqual(PIN_RESIST_PX);
    expect(rubberBand(-1000)).toBeGreaterThanOrEqual(-PIN_RESIST_PX);
  });
});

describe('flingVelocity', () => {
  it('measures the recent speed, signed', () => {
    expect(
      flingVelocity([
        { t: 0, x: 0 },
        { t: 50, x: -40 },
        { t: 100, x: -100 },
      ]),
    ).toBeCloseTo(-1);
  });
  it('ignores old movement and tiny samples', () => {
    expect(
      flingVelocity([
        { t: 0, x: 0 },
        { t: 500, x: 100 },
        { t: 600, x: 100 },
      ]),
    ).toBe(0);
    expect(flingVelocity([{ t: 0, x: 0 }])).toBe(0);
    expect(flingVelocity([])).toBe(0);
  });
});

describe('swipeZone / swipeEnd', () => {
  it('springs back when short and slow', () => {
    expect(swipeZone({ ...base, dx: 80 })).toBe('none');
    expect(swipeEnd({ ...base, dx: 80, velocity: 0.1 })).toBe('back');
  });
  it('dismisses one card past 35% of its width, either way', () => {
    expect(swipeEnd({ ...base, dx: 120, velocity: 0 })).toBe('dismiss');
    expect(swipeEnd({ ...base, dx: -120, velocity: 0 })).toBe('dismiss');
    expect(swipeEnd({ ...base, dx: 118, velocity: 0 })).toBe('back');
  });
  it('dismisses on a fast flick in the same direction only', () => {
    expect(swipeEnd({ ...base, dx: 40, velocity: 1 })).toBe('dismiss');
    expect(swipeEnd({ ...base, dx: -40, velocity: -1 })).toBe('dismiss');
    expect(swipeEnd({ ...base, dx: 40, velocity: -1 })).toBe('back');
    expect(swipeEnd({ ...base, dx: 10, velocity: 2 })).toBe('back');
  });
  it('dismisses all past 75% of the screen', () => {
    expect(swipeZone({ ...base, dx: 301 })).toBe('all');
    expect(swipeEnd({ ...base, dx: -301, velocity: 0 })).toBe('all');
    expect(swipeEnd({ ...base, dx: 299, velocity: 0 })).toBe('dismiss');
  });
  it('has no "all" when it is the only card', () => {
    expect(swipeZone({ ...base, canAll: false, dx: 380 })).toBe('one');
    expect(swipeEnd({ ...base, canAll: false, dx: 380, velocity: 0 })).toBe('dismiss');
  });
  it('never dismisses a pinned card, even flung', () => {
    expect(swipeZone({ ...base, pinned: true, dx: 5 })).toBe('none');
    expect(swipeZone({ ...base, pinned: true, dx: -60 })).toBe('pinned');
    expect(swipeEnd({ ...base, pinned: true, dx: 380, velocity: 3 })).toBe('back');
  });
});
