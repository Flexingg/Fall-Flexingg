import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChangeGate, debounced, fingerprint } from './changeGate';

describe('fingerprint', () => {
  it('is stable and sensitive to small changes', () => {
    expect(fingerprint('{"steps":100}')).toBe(fingerprint('{"steps":100}'));
    expect(fingerprint('{"steps":100}')).not.toBe(fingerprint('{"steps":101}'));
    expect(fingerprint('')).not.toBe(fingerprint(' '));
  });
});

describe('createChangeGate', () => {
  it('lets the first send through, then only changes', () => {
    const g = createChangeGate();
    expect(g.shouldSend('a', 0)).toBe(true);
    g.sent('a', 0);
    expect(g.shouldSend('a', 5)).toBe(false);
    expect(g.shouldSend('b', 5)).toBe(true);
  });
  it('does not count a send that never happened', () => {
    const g = createChangeGate();
    g.shouldSend('a', 0);
    expect(g.shouldSend('a', 1)).toBe(true);
  });
  it('re-sends unchanged content after the refresh time', () => {
    const g = createChangeGate(1000);
    g.sent('a', 0);
    expect(g.shouldSend('a', 999)).toBe(false);
    expect(g.shouldSend('a', 1000)).toBe(true);
  });
  it('reset forgets what was sent', () => {
    const g = createChangeGate();
    g.sent('a', 0);
    g.reset();
    expect(g.shouldSend('a', 1)).toBe(true);
  });
});

describe('debounced', () => {
  afterEach(() => vi.useRealTimers());
  it('runs once with the last arguments', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounced(fn, 100);
    d(1);
    d(2);
    d(3);
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(3);
  });
  it('can be cancelled', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounced(fn, 100);
    d();
    d.cancel();
    vi.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
  });
});
