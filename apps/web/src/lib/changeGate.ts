/**
 * Keeps the native bridge quiet. The live wallpaper and the home-screen widget are sent a JSON
 * snapshot every time Today refreshes; most refreshes change nothing, and each send is a trip
 * across the WebView bridge plus a disk write on the phone. A gate remembers a short fingerprint
 * of what was last sent and lets a send through only when it differs (or, optionally, when it has
 * been a long while, so a "last updated" time stays honest).
 */

/** A fast 32-bit FNV-1a fingerprint with the length mixed in. Not secure, just cheap. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${text.length.toString(36)}:${(h >>> 0).toString(36)}`;
}

export interface ChangeGate {
  /** True when this content should be sent now. Call `sent()` once the send really happened. */
  shouldSend(content: string, now?: number): boolean;
  sent(content: string, now?: number): void;
  /** Forget everything (sign-out), so the next content is always sent. */
  reset(): void;
}

export function createChangeGate(refreshMs = Infinity): ChangeGate {
  let last: string | null = null;
  let lastAt = 0;
  return {
    shouldSend(content, now = Date.now()) {
      return fingerprint(content) !== last || now - lastAt >= refreshMs;
    },
    sent(content, now = Date.now()) {
      last = fingerprint(content);
      lastAt = now;
    },
    reset() {
      last = null;
      lastAt = 0;
    },
  };
}

/** Run `fn` once things have been quiet for `ms`; a newer call replaces a pending one. */
export function debounced<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (...args: A) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  run.cancel = () => clearTimeout(timer);
  return run;
}
