/**
 * The person's own settings (display, rings, notifications, home cards, which app counts for each
 * stat). Kept on the device so the app works offline and without an account, and copied to
 * `users/{uid}/apps/gauntlet` (field `prefs`) when signed in, so a new phone gets them back.
 */
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { storage } from '../storage';
import { ctx } from './ctx';

const KEY = 'gauntlet.prefs.v1';
type Prefs = Record<string, unknown>;

let cache: Prefs | null = null;

async function load(): Promise<Prefs> {
  if (cache) return cache;
  try {
    cache = JSON.parse((await storage.get(KEY)) ?? '{}') as Prefs;
  } catch {
    cache = {};
  }
  return cache;
}

export async function getPref<T>(name: string, fallback: T): Promise<T> {
  const p = await load();
  return name in p ? (p[name] as T) : fallback;
}

export async function setPref(name: string, value: unknown): Promise<void> {
  const p = { ...(await load()), [name]: value };
  cache = p;
  await storage.set(KEY, JSON.stringify(p));
  const a = ctx.account;
  if (a?.cloud && ctx.db) {
    // Best effort: offline writes are queued by Firestore and sent later.
    void setDoc(
      doc(ctx.db, 'users', a.uid, 'apps', 'gauntlet'),
      { prefs: { [name]: value }, updated: serverTimestamp() },
      { merge: true },
    ).catch(() => undefined);
  }
}

/** After signing in: take the account's saved settings (the account wins over this device). */
export async function pullPrefs(): Promise<void> {
  const a = ctx.account;
  if (!a?.cloud || !ctx.db) return;
  try {
    const snap = await getDoc(doc(ctx.db, 'users', a.uid, 'apps', 'gauntlet'));
    const remote = (snap.data()?.prefs as Prefs | undefined) ?? {};
    cache = { ...(await load()), ...remote };
    await storage.set(KEY, JSON.stringify(cache));
  } catch {
    /* offline: keep this device's copy */
  }
}

export async function clearPrefs(): Promise<void> {
  cache = {};
  await storage.set(KEY, null);
}
