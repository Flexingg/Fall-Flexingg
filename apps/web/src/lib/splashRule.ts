/**
 * When the animated launch screen plays. It is ~3 s of forced animation, which is lovely once and
 * a tax every cold start after that (Android kills the app in the background often). So it plays
 * on the first launch, the first launch after an install or update, and then at most once a day.
 * Everything else goes straight in.
 */
export const SPLASH_KEY = 'gauntlet.splash';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SplashMemory {
  at: number;
  build: string;
}

export function parseSplashMemory(raw: string | null): SplashMemory | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SplashMemory>;
    return typeof v.at === 'number' && typeof v.build === 'string'
      ? { at: v.at, build: v.build }
      : null;
  } catch {
    return null;
  }
}

/** Plays the splash? `memory` is what was stored when it last played. */
export function splashDue(memory: SplashMemory | null, build: string, now: number): boolean {
  if (!memory) return true;
  if (memory.build !== build) return true;
  // A clock that went backwards counts as due, so a wrong date can't hide it forever.
  return now < memory.at || now - memory.at >= DAY_MS;
}
