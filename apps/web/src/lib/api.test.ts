import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./storage', () => ({ storage: { get: async () => null, set: async () => undefined } }));
vi.mock('./platform', () => ({ API_BASE: '', isNative: false, timezone: 'UTC' }));

type Handler = (url: string, auth: string | undefined) => Response | Promise<Response>;
const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let calls: { url: string; auth?: string }[] = [];
function mockFetch(handler: Handler) {
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const auth = (init.headers as Record<string, string>).Authorization;
    calls.push({ url, auth });
    return handler(url, auth);
  });
}
const count = (path: string) => calls.filter((c) => c.url === path).length;

async function freshApi() {
  vi.resetModules();
  return import('./api');
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.unstubAllGlobals());

describe('api sign-in refresh', () => {
  it('shares one refresh between requests that all get a 401 together', async () => {
    const { api, refreshSession } = await freshApi();
    let n = 0;
    mockFetch((url, auth) => {
      if (url === '/api/auth/refresh') return json(200, { accessToken: `t${++n}` });
      return auth === 'Bearer t1' ? json(200, { ok: url }) : json(401, { error: 'expired' });
    });
    await refreshSession(); // t1
    // The token expires on the server: t1 is no longer accepted.
    mockFetch((url, auth) => {
      if (url === '/api/auth/refresh') return json(200, { accessToken: `t${++n}` });
      return auth === 'Bearer t2' ? json(200, { ok: url }) : json(401, { error: 'expired' });
    });
    const results = await Promise.all(['/a', '/b', '/c', '/d'].map((p) => api<{ ok: string }>(p)));
    expect(results.map((r) => r.ok)).toEqual(['/a', '/b', '/c', '/d']);
    expect(count('/api/auth/refresh')).toBe(1);
  });

  it('resends a late 401 without refreshing again (the refresh token rotates)', async () => {
    const { api, refreshSession } = await freshApi();
    let n = 0;
    let releaseSlow: () => void = () => undefined;
    const slowGate = new Promise<void>((r) => (releaseSlow = r));
    mockFetch(async (url, auth) => {
      if (url === '/api/auth/refresh') return json(200, { accessToken: `t${++n}` });
      if (url === '/slow' && auth === 'Bearer t1') {
        await slowGate; // in flight with the old token while another request refreshes
        return json(401, { error: 'expired' });
      }
      return auth === 'Bearer t2' ? json(200, { ok: url }) : json(401, { error: 'expired' });
    });
    await refreshSession(); // t1
    const slow = api<{ ok: string }>('/slow');
    await api('/fast'); // 401 -> refresh -> t2
    expect(count('/api/auth/refresh')).toBe(2);
    releaseSlow();
    expect((await slow).ok).toBe('/slow');
    expect(count('/api/auth/refresh')).toBe(2); // no third
  });

  it('does not sign out when the refresh fails because the network is down', async () => {
    const { api, onSignedOut, refreshOutcome } = await freshApi();
    const out = vi.fn();
    onSignedOut(out);
    mockFetch((url) =>
      url === '/api/auth/refresh' ? json(200, { accessToken: 't1' }) : json(401),
    );
    await refreshOutcome();
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(api('/x')).rejects.toMatchObject({ status: 0, code: 'offline' });
    expect(out).not.toHaveBeenCalled();
  });

  it('signs out only when the server refuses the refresh token', async () => {
    const { api, onSignedOut } = await freshApi();
    const out = vi.fn();
    onSignedOut(out);
    mockFetch(() => json(401, { error: 'no' }));
    await expect(api('/x')).rejects.toMatchObject({ status: 401 });
    expect(out).toHaveBeenCalledTimes(1);
  });

  it('reports a server error while refreshing as unavailable, not signed out', async () => {
    const { refreshOutcome } = await freshApi();
    mockFetch(() => json(502, {}));
    expect(await refreshOutcome()).toBe('unavailable');
  });
});
