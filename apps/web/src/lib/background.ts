/**
 * The Android background job (android/.../background): every ~30 minutes, with the app closed, it
 * raises today's numbers in running challenges from Health Connect and shows new notifications
 * from the Cloud Functions' inbox. This hands it the signed-in account and which challenges to keep
 * fresh; it runs only when the person switched it on (phone notifications and/or background sync).
 */
import { registerPlugin } from '@capacitor/core';
import { addDays, todayIn } from '@gauntlet/shared';
import { COR925_FIREBASE_CONFIG } from './cor925/config';
import { platform } from './platform';

export type HealthBackground = 'granted' | 'prompt' | 'unavailable';

interface GauntletBackgroundPlugin {
  configure(opts: {
    apiKey: string;
    projectId: string;
    uid: string;
    refreshToken: string;
    notifications: boolean;
    healthSync: boolean;
    challenges: { id: string; metric: string; startDate: string; endDate: string }[];
  }): Promise<void>;
  stop(): Promise<void>;
  status(): Promise<{
    configured: boolean;
    notifications: boolean;
    healthSync: boolean;
    notificationPermission: 'granted' | 'denied' | 'prompt';
    healthBackground: HealthBackground;
    lastRun: string | null;
  }>;
  requestNotifications(): Promise<{ granted: boolean }>;
  requestHealthBackground(): Promise<{ granted: boolean }>;
}

export const GauntletBackground = registerPlugin<GauntletBackgroundPlugin>('GauntletBackground');

/** Only the Android app has the job (iPhone: HealthKit background delivery, later). */
export const hasBackgroundJob = platform === 'android';

/** Metrics the job can add up from Health Connect itself (HealthReader.METRICS). */
export const BACKGROUND_METRICS = ['steps', 'distance', 'active_calories', 'floors'];

/** The two switches, kept with the other settings. */
export async function backgroundPrefs(): Promise<{ notifications: boolean; healthSync: boolean }> {
  const { getPref } = await import('./local/prefs');
  return {
    notifications: await getPref<boolean>('phoneNotifications', false),
    healthSync: await getPref<boolean>('backgroundSync', false),
  };
}

export async function setBackgroundPref(
  name: 'phoneNotifications' | 'backgroundSync',
  on: boolean,
): Promise<void> {
  const { setPref } = await import('./local/prefs');
  await setPref(name, on);
  await configureBackground();
}

/**
 * Hand the job the current account and running challenges (after sign-in, each sync, and when a
 * switch changes). Challenges whose stat uses a chosen source app are left to the app, so the job
 * never publishes a different figure than the app would.
 */
export async function configureBackground(): Promise<void> {
  if (!hasBackgroundJob) return;
  try {
    const { ctx } = await import('./local/ctx');
    const account = ctx.account;
    if (!account?.cloud || !ctx.db) return;
    const { getCor925Firebase } = await import('./cor925/firebase');
    const user = getCor925Firebase().auth.currentUser;
    if (!user?.refreshToken) return;
    const prefs = await backgroundPrefs();
    const { priorities } = await import('./local/me');
    const chosen = await priorities();
    const { collection, getDocs, query, where } = await import('firebase/firestore');
    const snap = await getDocs(
      query(collection(ctx.db, 'challenges'), where('members', 'array-contains', account.uid)),
    );
    const { toChallenge } = await import('./local/challenges');
    const challenges = snap.docs
      .map((d) => toChallenge(d.id, d.data()))
      .filter((c) => {
        const t = todayIn(c.timezone);
        return (
          BACKGROUND_METRICS.includes(c.metric) &&
          !chosen[c.metric]?.length &&
          t >= c.startDate &&
          t <= addDays(c.endDate, 1)
        );
      })
      .map((c) => ({ id: c.id, metric: c.metric, startDate: c.startDate, endDate: c.endDate }));
    await GauntletBackground.configure({
      apiKey: COR925_FIREBASE_CONFIG.apiKey,
      projectId: COR925_FIREBASE_CONFIG.projectId,
      uid: account.uid,
      refreshToken: user.refreshToken,
      ...prefs,
      challenges,
    });
  } catch {
    /* best effort: the next sync tries again */
  }
}

/** Signing out: the job forgets the account. */
export async function stopBackground(): Promise<void> {
  if (!hasBackgroundJob) return;
  await GauntletBackground.stop().catch(() => undefined);
}
