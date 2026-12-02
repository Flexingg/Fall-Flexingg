/**
 * A screen that already has numbers on it shouldn't be covered by a red box because a refresh
 * failed (the phone just woke up and the network isn't back yet). Screens hand their query's error
 * to ErrorBox; this finds the query that error belongs to and says whether it still holds data.
 * Errors that don't belong to a query (a button's own failure) are never softened.
 */
import type { QueryCache } from '@tanstack/react-query';

export function errorHasData(cache: QueryCache, error: unknown): boolean {
  if (!error) return false;
  return cache.getAll().some((q) => q.state.error === error && q.state.data !== undefined);
}
