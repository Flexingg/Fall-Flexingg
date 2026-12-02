import { describe, expect, it } from 'vitest';
import { parseSplashMemory, splashDue } from './splashRule';

const H = 60 * 60 * 1000;

describe('splashDue', () => {
  it('plays on the very first launch', () => {
    expect(splashDue(null, 'b1', 1000)).toBe(true);
  });
  it('plays on the first launch after an update', () => {
    expect(splashDue({ at: 1000, build: 'b1' }, 'b2', 1000 + H)).toBe(true);
  });
  it('skips a second launch the same day', () => {
    expect(splashDue({ at: 0, build: 'b1' }, 'b1', 23 * H)).toBe(false);
  });
  it('plays again after a day', () => {
    expect(splashDue({ at: 0, build: 'b1' }, 'b1', 24 * H)).toBe(true);
  });
  it('plays when the clock went backwards', () => {
    expect(splashDue({ at: 10 * H, build: 'b1' }, 'b1', 5 * H)).toBe(true);
  });
});

describe('parseSplashMemory', () => {
  it('reads what was saved and ignores junk', () => {
    expect(parseSplashMemory('{"at":5,"build":"x"}')).toEqual({ at: 5, build: 'x' });
    expect(parseSplashMemory(null)).toBeNull();
    expect(parseSplashMemory('nope')).toBeNull();
    expect(parseSplashMemory('{"at":"5"}')).toBeNull();
  });
});
