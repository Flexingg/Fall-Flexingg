/**
 * How a failed read is retried. A phone coming back from sleep often has no network for a few
 * seconds, so "can't reach the server" gets many slow-growing retries (about a minute in all)
 * instead of the two quick ones that used to run out before the radio was back. Real answers from
 * the server ("not found", "not allowed") are never retried.
 */
import { ApiError } from './api';

const OFFLINE_RETRIES = 6;
const SERVER_RETRIES = 3;
const OTHER_RETRIES = 2;
const MAX_DELAY_MS = 30_000;

/** True when the request never reached the server (no network, DNS, a dropped connection). */
export const isOfflineError = (err: unknown): boolean =>
  err instanceof ApiError && err.status === 0;

/** `failureCount` is how many tries have failed so far (0 after the first failure). */
export function shouldRetry(failureCount: number, err: unknown): boolean {
  if (isOfflineError(err)) return failureCount < OFFLINE_RETRIES;
  if (err instanceof ApiError) {
    if (err.status === 408 || err.status === 429 || err.status >= 500)
      return failureCount < SERVER_RETRIES;
    if (err.status >= 400) return false;
  }
  return failureCount < OTHER_RETRIES;
}

/** 1 s, 2 s, 4 s ... up to 30 s, with a little jitter so many queries don't hit at the same instant. */
export function retryDelay(failureCount: number, random: () => number = Math.random): number {
  const base = Math.min(MAX_DELAY_MS, 1000 * 2 ** failureCount);
  return Math.round(base * (0.8 + random() * 0.4));
}
