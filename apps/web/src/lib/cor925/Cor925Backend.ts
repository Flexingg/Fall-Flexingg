/**
 * Unified Cor925 store-build backend facade.
 *
 * Combines `LocalHealthStore` (100% on-device health metrics & Salt/Hevy/Liftosaur data)
 * with Cor925 Firestore (shared friends + private challenges + derived score publishing).
 */
import { addDays, buildToday, todayIn, type WeightGoalParams } from '@gauntlet/shared';
import type { Firestore } from 'firebase/firestore';
import { LocalHealthStore, type KeyValueStore } from '../localHealth/store';
import {
  listMyChallenges,
  publishMyChallengeScores,
  type Cor925Challenge,
} from './challenges';
import { syncSaltIntoLocalStore } from './saltSync';

export interface Cor925UserContext {
  uid: string;
  displayName: string;
  photoURL: string;
  timezone: string;
}

export class Cor925Backend {
  readonly local: LocalHealthStore;

  constructor(
    private readonly db: Firestore,
    private readonly user: Cor925UserContext,
    kv: KeyValueStore,
  ) {
    this.local = new LocalHealthStore(kv);
  }

  /** Pull the user's own Salt metrics (if they use Salt) into LocalHealthStore. */
  async syncSalt(lookbackDays = 30): Promise<number> {
    const today = todayIn(this.user.timezone);
    const fromDate = addDays(today, -lookbackDays);
    return syncSaltIntoLocalStore(this.db, this.user.uid, this.local, { fromDate });
  }

  /** Build Today screen metrics 100% locally with zero server calls. */
  async getToday(priorities?: Record<string, readonly string[]>) {
    const today = todayIn(this.user.timezone);
    const rows = await this.local.mergedRows({ from: today, to: today, priorities });
    return buildToday(rows, today);
  }

  /**
   * Publish ONLY derived daily scores for every active challenge this user belongs to.
   * Raw health data and raw weight never leave the phone.
   */
  async publishActiveChallenges(opts: {
    weightGoalsByChallengeId?: Record<string, WeightGoalParams>;
    priorities?: Record<string, readonly string[]>;
  } = {}): Promise<{ published: number; challenges: Cor925Challenge[] }> {
    const today = todayIn(this.user.timezone);
    const challenges = await listMyChallenges(this.db, this.user.uid);
    const active = challenges.filter((c) => c.endDate >= addDays(today, -2));
    if (active.length === 0) return { published: 0, challenges };

    const earliest = active.reduce(
      (min, c) => (c.startDate < min ? c.startDate : min),
      active[0]!.startDate,
    );
    const rows = await this.local.mergedRows({
      from: addDays(earliest, -30),
      to: today,
      priorities: opts.priorities,
    });

    for (const c of active) {
      await publishMyChallengeScores(
        this.db,
        c,
        this.user.uid,
        this.user.displayName,
        this.user.photoURL,
        rows,
        opts.weightGoalsByChallengeId?.[c.id],
      );
    }

    return { published: active.length, challenges };
  }
}
