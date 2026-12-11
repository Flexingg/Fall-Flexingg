/**
 * How screens ask for data. Every request is answered in the app (see local/router.ts): the
 * on-device health store for the person's own numbers, Cor925 Firestore for friends and challenges.
 */
import { ApiError, offline } from './apiError';
import { dispatch } from './local';

export { ApiError } from './apiError';

const signedOutListeners = new Set<() => void>();
export function onSignedOut(fn: () => void) {
  signedOutListeners.add(fn);
  return () => signedOutListeners.delete(fn);
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  const code = (err as { code?: string })?.code ?? '';
  // Firestore's own failures, in words the screens already handle.
  if (code === 'permission-denied')
    return new ApiError("You don't have access to that.", 403, 'forbidden');
  if (code === 'not-found') return new ApiError('Not found', 404, 'not_found');
  if (code === 'unavailable' || code === 'deadline-exceeded') return offline();
  if (code === 'unauthenticated') return new ApiError('Sign in again.', 401, 'sign_in_required');
  return new ApiError((err as Error)?.message || 'Something went wrong', 500);
}

export async function api<T>(
  path: string,
  init: { method?: string; json?: unknown } = {},
): Promise<T> {
  try {
    return (await dispatch(init.method ?? 'GET', path, init.json)) as T;
  } catch (err) {
    throw toApiError(err);
  }
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, json: unknown = {}) => api<T>(path, { method: 'POST', json });
export const patch = <T>(path: string, json: unknown) => api<T>(path, { method: 'PATCH', json });
export const put = <T>(path: string, json: unknown) => api<T>(path, { method: 'PUT', json });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });

/** Invite previews work signed out too: same router. */
export const publicGet = get;
