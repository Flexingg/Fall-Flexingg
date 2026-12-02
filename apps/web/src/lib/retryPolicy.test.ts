import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { isOfflineError, retryDelay, shouldRetry } from './retryPolicy';

const offline = new ApiError('Offline', 0, 'offline');

describe('shouldRetry', () => {
  it('keeps trying a dead network for about a minute', () => {
    for (let n = 0; n < 6; n++) expect(shouldRetry(n, offline)).toBe(true);
    expect(shouldRetry(6, offline)).toBe(false);
  });
  it('never retries a real answer from the server', () => {
    expect(shouldRetry(0, new ApiError('Not found', 404))).toBe(false);
    expect(shouldRetry(0, new ApiError('Nope', 403))).toBe(false);
    expect(shouldRetry(0, new ApiError('Sign in', 401))).toBe(false);
  });
  it('retries server hiccups a few times', () => {
    expect(shouldRetry(2, new ApiError('Boom', 502))).toBe(true);
    expect(shouldRetry(3, new ApiError('Boom', 502))).toBe(false);
    expect(shouldRetry(0, new ApiError('Slow down', 429))).toBe(true);
  });
  it('gives unknown errors two more tries', () => {
    expect(shouldRetry(1, new Error('x'))).toBe(true);
    expect(shouldRetry(2, new Error('x'))).toBe(false);
  });
});

describe('retryDelay', () => {
  it('grows and caps', () => {
    const mid = () => 0.5;
    expect([0, 1, 2, 3, 4].map((n) => retryDelay(n, mid))).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(retryDelay(9, mid)).toBe(30_000);
  });
  it('jitters within 20%', () => {
    expect(retryDelay(1, () => 0)).toBe(1600);
    expect(retryDelay(1, () => 1)).toBe(2400);
  });
});

describe('isOfflineError', () => {
  it('only matches a request that never arrived', () => {
    expect(isOfflineError(offline)).toBe(true);
    expect(isOfflineError(new ApiError('x', 500))).toBe(false);
    expect(isOfflineError(new Error('x'))).toBe(false);
  });
});
