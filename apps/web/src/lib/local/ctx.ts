/**
 * Who is signed in, and where their data lives. A cloud account (Google / Apple, Cor925 Firebase)
 * gets friends and challenges; "no account" keeps everything on this device.
 */
import { todayIn } from '@gauntlet/shared';
import type { Firestore } from 'firebase/firestore';
import { signInRequired } from '../apiError';
import { LocalHealthStore } from '../localHealth/store';
import { timezone } from '../platform';
import { storage } from '../storage';

export interface Account {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  /** True when signed into a Cor925 account; false when using the app without one. */
  cloud: boolean;
}

export const ctx: { account: Account | null; db: Firestore | null } = {
  account: null,
  db: null,
};

/** The on-device health store (one per app). */
export const localStore = new LocalHealthStore(storage);

export function account(): Account {
  if (!ctx.account) throw signInRequired();
  return ctx.account;
}

/** The signed-in Cor925 account and its Firestore; throws "sign in" when there is none. */
export function cloud(): { db: Firestore; uid: string; account: Account } {
  const a = ctx.account;
  if (!a?.cloud || !ctx.db) throw signInRequired();
  return { db: ctx.db, uid: a.uid, account: a };
}

export const hasCloud = () => !!ctx.account?.cloud && !!ctx.db;
export const today = (tz = timezone) => todayIn(tz);
