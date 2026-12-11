/**
 * The app's request router. Screens ask for `/api/...` paths (the shape the app was built around);
 * there is no server any more, so each path is answered here, on the phone, from the on-device
 * health store and the Cor925 Firestore. Handler modules register their routes with `route()`.
 */
import { ApiError } from '../apiError';

export interface RouteArgs {
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}
type Handler = (a: RouteArgs) => Promise<unknown> | unknown;

interface Route {
  method: string;
  re: RegExp;
  keys: string[];
  handler: Handler;
}

const routes: Route[] = [];

/** Register a handler: `route('GET /api/challenges/:id', ...)`. */
export function route(spec: string, handler: Handler): void {
  const [method, pattern] = spec.split(' ') as [string, string];
  const keys: string[] = [];
  const re = new RegExp(
    `^${pattern.replace(/:(\w+)/g, (_, k: string) => {
      keys.push(k);
      return '([^/]+)';
    })}/?$`,
  );
  routes.push({ method, re, keys, handler });
}

export async function dispatch(method: string, path: string, body: unknown): Promise<unknown> {
  const url = new URL(path, 'http://gauntlet.local');
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(url.pathname);
    if (!m) continue;
    const params: Record<string, string> = {};
    r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1]!)));
    // A copy, so a handler can't change what the caller still holds.
    const copy = body === undefined ? undefined : structuredClone(body);
    return (await r.handler({ params, query: url.searchParams, body: copy })) ?? { ok: true };
  }
  throw new ApiError("That isn't available in this version of Gauntlet.", 404, 'not_available');
}
