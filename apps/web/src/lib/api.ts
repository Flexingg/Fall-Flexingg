import type { LoginResponse, RefreshResponse } from '@gauntlet/shared';
import { API_BASE, isNative, timezone } from './platform';
import { storage } from './storage';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

const REFRESH_KEY = 'gauntlet.refresh';

/** Where the Gauntlet API lives. Fixed for the web app; on Android the user can set it. */
let apiBase = API_BASE;
export const getApiBase = () => apiBase;
export function setApiBase(url: string) {
  apiBase = url.replace(/\/+$/, '');
  setAccessToken(null);
}

let accessToken: string | null = null;
/** Bumped whenever the access token changes, so a request can tell "someone already refreshed". */
let tokenVersion = 0;
function setAccessToken(t: string | null) {
  accessToken = t;
  tokenVersion++;
}
/** ok: new token. denied: the server refused the refresh token (signed out). offline: never reached
 * the server. unavailable: reached it but it errored (5xx). Only `denied` should sign anyone out. */
export type RefreshOutcome = 'ok' | 'denied' | 'offline' | 'unavailable';
let refreshing: Promise<RefreshOutcome> | null = null;
const signedOutListeners = new Set<() => void>();

export function onSignedOut(fn: () => void) {
  signedOutListeners.add(fn);
  return () => signedOutListeners.delete(fn);
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { 'X-Timezone': timezone, ...extra };
  if (isNative) h['X-Gauntlet-Client'] = 'native';
  if (accessToken) h.Authorization = `Bearer ${accessToken}`;
  return h;
}

const offlineError = () =>
  new ApiError("Can't reach Gauntlet. Check your connection.", 0, 'offline');

async function raw(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const { json, ...rest } = init;
  try {
    return await fetch(`${apiBase}${path}`, {
      ...rest,
      credentials: 'include',
      headers: headers(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw offlineError();
  }
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok)
    throw new ApiError(body?.error ?? `Request failed (${res.status})`, res.status, body?.code);
  return body as T;
}

/** Use the refresh token (cookie on web, stored token on Android) to get a new access token. */
export function refreshSession(): Promise<boolean> {
  return refreshOutcome().then((o) => o === 'ok');
}

/**
 * One refresh at a time: every caller that arrives while it runs waits for the same one (the refresh
 * token rotates, so a second concurrent refresh would be refused and sign the person out).
 */
export function refreshOutcome(): Promise<RefreshOutcome> {
  refreshing ??= (async (): Promise<RefreshOutcome> => {
    try {
      const stored = isNative ? await storage.get(REFRESH_KEY) : null;
      if (isNative && !stored) return 'denied';
      const res = await raw('/api/auth/refresh', {
        method: 'POST',
        json: stored ? { refreshToken: stored } : {},
      });
      if (!res.ok) {
        if (res.status === 401) {
          await clearSession();
          return 'denied';
        }
        return 'unavailable';
      }
      await adoptTokens(await res.json());
      return 'ok';
    } catch (err) {
      return err instanceof ApiError && err.status === 0 ? 'offline' : 'unavailable';
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function adoptTokens(t: RefreshResponse) {
  setAccessToken(t.accessToken);
  if (t.refreshToken) await storage.set(REFRESH_KEY, t.refreshToken);
}

async function clearSession() {
  setAccessToken(null);
  await storage.set(REFRESH_KEY, null);
}

export async function api<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  if (import.meta.env.VITE_STORE_BUILD === '1') throw offlineError();
  if (!accessToken) await refreshOutcome();
  const sentWith = tokenVersion;
  let res = await raw(path, init);
  if (res.status === 401) {
    // A burst of requests sent with an expired token all come back 401 together. If another one
    // already got a new token while this one was in flight, just resend; otherwise share the one
    // refresh (see refreshOutcome) and resend.
    if (accessToken && tokenVersion !== sentWith) res = await raw(path, init);
    else {
      const outcome = await refreshOutcome();
      if (outcome === 'ok') res = await raw(path, init);
      else if (outcome === 'denied') signedOutListeners.forEach((fn) => fn());
      // Offline or a server hiccup while refreshing is not "signed out": say so and let the caller retry.
      else if (outcome === 'offline') throw offlineError();
      else throw new ApiError('Gauntlet is having trouble right now. Try again soon.', 503);
    }
  }
  return parse<T>(res);
}

/** The sign-in header, for requests made outside fetch (an upload that reports progress). */
export async function authHeader(): Promise<Record<string, string>> {
  if (!accessToken) await refreshOutcome();
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, json: unknown = {}) => api<T>(path, { method: 'POST', json });
export const patch = <T>(path: string, json: unknown) => api<T>(path, { method: 'PATCH', json });
export const put = <T>(path: string, json: unknown) => api<T>(path, { method: 'PUT', json });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });

export async function login(
  path: '/api/auth/login' | '/api/auth/login/2fa' | '/api/auth/signup' | '/api/auth/demo',
  body: unknown,
): Promise<LoginResponse> {
  const res = await raw(path, { method: 'POST', json: body });
  const data = await parse<LoginResponse>(res);
  if (data.status === 'ok') await adoptTokens(data);
  return data;
}

export async function logout() {
  const stored = isNative ? await storage.get(REFRESH_KEY) : null;
  await raw('/api/auth/logout', {
    method: 'POST',
    json: stored ? { refreshToken: stored } : {},
  }).catch(() => undefined);
  await clearSession();
}

/** Public endpoints (invite previews) that work signed out. */
export async function publicGet<T>(path: string): Promise<T> {
  return parse<T>(await raw(path));
}
