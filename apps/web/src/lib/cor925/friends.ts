/**
 * Shared Cor925 Friends client for Gauntlet.
 * Mirrors Word's zero-trust friend model (`Word/docs/social.md`, `cor925/firestore.rules`):
 * every new friendship starts with all `grants.gauntlet.*` set to `false`.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { randomCode } from './config';

export interface GauntletGrants {
  challenges: boolean;
  profileStats: boolean;
  events: boolean;
}

export const EMPTY_GAUNTLET_GRANTS: GauntletGrants = {
  challenges: false,
  profileStats: false,
  events: false,
};

export interface Cor925Friend {
  uid: string;
  name: string;
  photoURL: string;
  grants: GauntletGrants;
}

export interface Cor925FriendRequest {
  id: string;
  from: string;
  to: string;
  fromName: string;
  fromPhoto: string;
}

/** Ensure `profiles/{uid}` and its single live `friendCodes/{code}` exist. */
export async function ensureFriendProfile(
  db: Firestore,
  uid: string,
  displayName: string,
  photoURL = '',
): Promise<string> {
  const profRef = doc(db, 'profiles', uid);
  const existing = await getDoc(profRef);
  if (existing.exists() && typeof existing.data().friendCode === 'string') {
    return existing.data().friendCode as string;
  }
  const code = randomCode(8);
  const batch = writeBatch(db);
  batch.set(profRef, {
    displayName,
    photoURL,
    friendCode: code,
    updated: serverTimestamp(),
  });
  batch.set(doc(db, 'friendCodes', code), {
    uid,
    created: serverTimestamp(),
  });
  await batch.commit();
  return code;
}

/** Look up a friend code (single get) and create `friendRequests/{me}_{them}`. */
export async function sendFriendRequestByCode(
  db: Firestore,
  myUid: string,
  myName: string,
  myPhoto: string,
  code: string,
): Promise<string> {
  const clean = code.trim().toUpperCase();
  const codeSnap = await getDoc(doc(db, 'friendCodes', clean));
  if (!codeSnap.exists()) throw new Error('Friend code not found.');
  const targetUid = codeSnap.data().uid as string;
  if (targetUid === myUid) throw new Error("You can't add yourself.");

  await setDoc(doc(db, 'friendRequests', `${myUid}_${targetUid}`), {
    from: myUid,
    to: targetUid,
    fromName: myName,
    fromPhoto: myPhoto,
    created: serverTimestamp(),
  });
  return targetUid;
}

/** Accept an incoming request: create both friend docs with all grants false, then delete request. */
export async function acceptFriendRequest(
  db: Firestore,
  myUid: string,
  fromUid: string,
  myName: string,
  fromName: string,
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', myUid, 'friends', fromUid), {
    since: serverTimestamp(),
    name: fromName,
    photoURL: '',
    grants: { gauntlet: { ...EMPTY_GAUNTLET_GRANTS } },
  });
  batch.set(doc(db, 'users', fromUid, 'friends', myUid), {
    since: serverTimestamp(),
    name: myName,
    photoURL: '',
    grants: { gauntlet: { ...EMPTY_GAUNTLET_GRANTS } },
  });
  batch.delete(doc(db, 'friendRequests', `${fromUid}_${myUid}`));
  await batch.commit();
}

export async function declineFriendRequest(
  db: Firestore,
  myUid: string,
  fromUid: string,
): Promise<void> {
  await deleteDoc(doc(db, 'friendRequests', `${fromUid}_${myUid}`));
}

/** Update what `myUid` grants `friendUid` in Gauntlet, preserving any existing Word grants. */
export async function updateGauntletGrants(
  db: Firestore,
  myUid: string,
  friendUid: string,
  gauntlet: GauntletGrants,
): Promise<void> {
  const ref = doc(db, 'users', myUid, 'friends', friendUid);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Friendship not found.');
  const existingGrants = (snap.data().grants as Record<string, unknown> | undefined) ?? {};
  await updateDoc(ref, {
    grants: { ...existingGrants, gauntlet },
  });
}

export async function removeFriend(
  db: Firestore,
  myUid: string,
  friendUid: string,
): Promise<void> {
  await deleteDoc(doc(db, 'users', friendUid, 'friends', myUid)).catch(() => {});
  await deleteDoc(doc(db, 'users', myUid, 'friends', friendUid));
}

export async function listFriends(db: Firestore, myUid: string): Promise<Cor925Friend[]> {
  const snap = await getDocs(collection(db, 'users', myUid, 'friends'));
  return snap.docs.map((d) => {
    const data = d.data();
    const g = (data.grants as { gauntlet?: Partial<GauntletGrants> } | undefined)?.gauntlet ?? {};
    return {
      uid: d.id,
      name: (data.name as string | undefined) ?? '',
      photoURL: (data.photoURL as string | undefined) ?? '',
      grants: {
        challenges: g.challenges === true,
        profileStats: g.profileStats === true,
        events: g.events === true,
      },
    };
  });
}

export async function listIncomingFriendRequests(
  db: Firestore,
  myUid: string,
): Promise<Cor925FriendRequest[]> {
  const snap = await getDocs(
    query(collection(db, 'friendRequests'), where('to', '==', myUid)),
  );
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      from: data.from as string,
      to: data.to as string,
      fromName: (data.fromName as string | undefined) ?? '',
      fromPhoto: (data.fromPhoto as string | undefined) ?? '',
    };
  });
}
