/**
 * Other people as the screens show them (PublicUser): name and initials from their shared Cor925
 * profile (`profiles/{uid}`), looked up once per app session.
 */
import { initials, type PublicUser } from '@gauntlet/shared';
import { doc, getDoc } from 'firebase/firestore';
import { cloud } from './ctx';

const cache = new Map<string, Promise<PublicUser>>();

export function publicUser(uid: string, name: string | null | undefined): PublicUser {
  const n = (name ?? '').trim() || 'Someone';
  return { id: uid, displayName: n, initials: initials(n) };
}

/** Remember a name we already know (from a score or friend doc) so it isn't looked up again. */
export function rememberUser(uid: string, name: string | null | undefined) {
  if (name?.trim()) cache.set(uid, Promise.resolve(publicUser(uid, name)));
}

export function getUser(uid: string): Promise<PublicUser> {
  let p = cache.get(uid);
  if (!p) {
    const { db } = cloud();
    p = getDoc(doc(db, 'profiles', uid))
      .then((s) => publicUser(uid, (s.data()?.displayName as string | undefined) ?? null))
      .catch(() => publicUser(uid, null));
    cache.set(uid, p);
  }
  return p;
}

export async function getUsers(uids: Iterable<string>): Promise<Map<string, PublicUser>> {
  const list = [...new Set(uids)];
  const found = await Promise.all(list.map((id) => getUser(id)));
  return new Map(found.map((u) => [u.id, u]));
}

export function forgetUsers() {
  cache.clear();
}
