/**
 * The app's one QueryClient, and how it recovers from a flaky phone network. After Android has
 * dozed, the WebView's network can be down for a few seconds after the app comes back. Reads then
 * retry with backoff (retryPolicy.ts), and the moment the app resumes or the network returns we
 * look again at everything that failed or is waiting, instead of leaving an error up until the
 * next poll minutes later.
 */
import { App as CapApp } from '@capacitor/app';
import { focusManager, QueryClient, type QueryClientConfig } from '@tanstack/react-query';
import { isNative } from './platform';
import { retryDelay, shouldRetry } from './retryPolicy';

/** A query that failed, or is paused waiting for a network: worth another go when we're back. */
export function isRecoverable(state: { status: string; fetchStatus: string }): boolean {
  return state.status === 'error' || state.fetchStatus === 'paused';
}

export const queryConfig: QueryClientConfig = {
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: shouldRetry,
      retryDelay: (count) => retryDelay(count),
      // navigator.onLine is unreliable in an Android WebView (often stale after sleep), so don't let
      // it park requests: try, and let the backoff above cover a network that isn't up yet.
      networkMode: 'always',
    },
    // Same reason: a tap should fail with a clear message rather than hang waiting for "online".
    mutations: { networkMode: 'always' },
  },
};

export const queryClient = new QueryClient(queryConfig);

let wired = false;
/** Wire app resume and the network coming back to the query client. Safe to call once at start. */
export function installNetworkRecovery(qc: QueryClient = queryClient): void {
  if (wired || typeof window === 'undefined') return;
  wired = true;

  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Several signals arrive together on resume (resume, visibility, online): act once. */
  const recover = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.visibilityState === 'hidden') return;
      void qc.refetchQueries({
        type: 'active',
        predicate: (q) => isRecoverable(q.state),
      });
    }, 400);
  };

  window.addEventListener('online', recover);
  if (!isNative) return;
  // The WebView doesn't always fire visibilitychange when the activity comes back; the app's own
  // resume event is reliable. Tell the focus manager so stale queries refetch (refetchOnWindowFocus).
  focusManager.setEventListener((handleFocus) => {
    const onVisible = () => handleFocus(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVisible);
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      handleFocus(isActive);
      if (isActive) recover();
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      void sub.then((h) => h.remove());
    };
  });
}
