/**
 * Reads the signed-in user's own Salt data (`users/{uid}/apps/salt/...`) from Cor925 Firestore
 * and merges derived nutrition, hydration, local weight, and fasting metrics into `LocalHealthStore`.
 *
 * Zero raw data is copied to any Gauntlet collection.
 */
import { collection, doc, getDoc, getDocs, query, where, type Firestore } from 'firebase/firestore';
import {
  mapSaltToLocalMetrics,
  type SaltFastEntry,
  type SaltFoodEntry,
  type SaltGoals,
  type SaltWaterEntry,
  type SaltWeightEntry,
} from '../localHealth/saltMapper';
import type { LocalHealthStore } from '../localHealth/store';

export async function syncSaltIntoLocalStore(
  db: Firestore,
  uid: string,
  store: LocalHealthStore,
  opts: { fromDate: string; dateOf?: (ms: number) => string; nowMs?: number },
): Promise<number> {
  const rootSnap = await getDoc(doc(db, 'users', uid, 'apps', 'salt'));
  const goals =
    (rootSnap.data()?.settings as { goals?: { values?: SaltGoals } } | undefined)?.goals?.values ??
    null;

  const [entriesSnap, waterSnap, weightSnap, fastsSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, 'users', uid, 'apps', 'salt', 'entries'),
        where('entryDate', '>=', opts.fromDate),
      ),
    ),
    getDocs(
      query(
        collection(db, 'users', uid, 'apps', 'salt', 'water'),
        where('entryDate', '>=', opts.fromDate),
      ),
    ),
    getDocs(
      query(
        collection(db, 'users', uid, 'apps', 'salt', 'weight'),
        where('entryDate', '>=', opts.fromDate),
      ),
    ),
    getDocs(collection(db, 'users', uid, 'apps', 'salt', 'fasts')),
  ]);

  const metrics = mapSaltToLocalMetrics({
    goals,
    entries: entriesSnap.docs.map((d) => d.data() as SaltFoodEntry),
    water: waterSnap.docs.map((d) => d.data() as SaltWaterEntry),
    weight: weightSnap.docs.map((d) => d.data() as SaltWeightEntry),
    fasts: fastsSnap.docs.map((d) => d.data() as SaltFastEntry),
    dateOf: opts.dateOf,
    nowMs: opts.nowMs,
  });

  await store.upsertMetrics(metrics);
  return metrics.length;
}
