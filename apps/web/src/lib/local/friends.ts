/**
 * Friends, on the Cor925 friends shared with Word and Salt:
 *   users/{uid}/friends/{fid}   one doc per side; `grants.gauntlet` = what uid lets fid do
 *   friendRequests/{from}_{to}  pending requests
 *   profiles/{uid}, friendCodes/{code}  name and the 8-character friend code
 *
 * Gauntlet asks for one grant by default: `challenges` (a friend may invite me to a challenge).
 * It is switched on for each new friend unless the person turned "Friends can invite me" off.
 */
import {
  type Friend,
  type FriendRequest,
  type FriendsResponse,
  type Invite,
  type InvitePreview,
} from '@gauntlet/shared';
import {
  arrayUnion,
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
} from 'firebase/firestore';
import { badRequest, notFound } from '../apiError';
import {
  acceptFriendRequest,
  EMPTY_GAUNTLET_GRANTS,
  ensureFriendProfile,
  removeFriend,
  updateGauntletGrants,
  type GauntletGrants,
} from '../cor925/friends';
import { cloud } from './ctx';
import { getPref } from './prefs';
import { route } from './router';
import { getUser, publicUser, rememberUser } from './users';

interface FriendDoc {
  uid: string;
  name: string;
  /** What I let them do. */
  grants: GauntletGrants;
}

async function friendDocs(): Promise<FriendDoc[]> {
  const { db, uid } = cloud();
  const snap = await getDocs(collection(db, 'users', uid, 'friends'));
  return snap.docs.map((d) => {
    const x = d.data();
    const g = (x.grants?.gauntlet ?? {}) as Partial<GauntletGrants>;
    rememberUser(d.id, x.name);
    return {
      uid: d.id,
      name: (x.name as string) ?? '',
      grants: { ...EMPTY_GAUNTLET_GRANTS, ...g },
    };
  });
}

export async function friendUids(): Promise<string[]> {
  return (await friendDocs()).map((f) => f.uid);
}

/** Turn on "may invite me to challenges" for friends who don't have it yet (unless I said no). */
async function grantInvites(friends: FriendDoc[]) {
  const { db, uid } = cloud();
  if (!(await getPref('friendsCanInvite', true))) return;
  const seen = new Set(await getPref<string[]>('inviteGrantSeen', []));
  for (const f of friends) {
    if (f.grants.challenges || seen.has(f.uid)) continue;
    await updateGauntletGrants(db, uid, f.uid, { ...f.grants, challenges: true }).catch(
      () => undefined,
    );
    f.grants.challenges = true;
    seen.add(f.uid);
  }
  const { setPref } = await import('./prefs');
  await setPref('inviteGrantSeen', [...seen]);
}

route('GET /api/friends', async (): Promise<FriendsResponse> => {
  const { db, uid } = cloud();
  const list = await friendDocs();
  void grantInvites(list);
  const [incoming, outgoing] = await Promise.all([
    getDocs(query(collection(db, 'friendRequests'), where('to', '==', uid))),
    getDocs(query(collection(db, 'friendRequests'), where('from', '==', uid))),
  ]);
  const friends: Friend[] = await Promise.all(
    list.map(async (f) => {
      const u = f.name ? publicUser(f.uid, f.name) : await getUser(f.uid);
      return { ...u, lastSyncedAt: null, status: null, sharedRank: null, online: false };
    }),
  );
  const requests: FriendRequest[] = [
    ...incoming.docs.map((d) => {
      const x = d.data();
      rememberUser(x.from, x.fromName);
      return {
        id: x.from as string,
        user: publicUser(x.from, x.fromName),
        direction: 'incoming' as const,
        createdAt: x.created?.toDate?.().toISOString() ?? new Date().toISOString(),
      };
    }),
    ...(await Promise.all(
      outgoing.docs.map(async (d) => {
        const x = d.data();
        return {
          id: x.to as string,
          user: await getUser(x.to),
          direction: 'outgoing' as const,
          createdAt: x.created?.toDate?.().toISOString() ?? new Date().toISOString(),
        };
      }),
    )),
  ];
  friends.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { friends, requests };
});

/** Send a request to someone (by uid, or by their friend code). Accepts theirs if they asked first. */
export async function requestFriend(target: string): Promise<{ status: 'requested' | 'friends' }> {
  const { db, uid, account } = cloud();
  if (target === uid) throw badRequest("You can't add yourself.");
  const theirs = await getDoc(doc(db, 'friendRequests', `${target}_${uid}`)).catch(() => null);
  if (theirs?.exists()) {
    await acceptFriendRequest(
      db,
      uid,
      target,
      account.displayName,
      (theirs.data().fromName as string) ?? '',
    );
    return { status: 'friends' };
  }
  const already = await getDoc(doc(db, 'users', uid, 'friends', target)).catch(() => null);
  if (already?.exists()) return { status: 'friends' };
  await setDoc(doc(db, 'friendRequests', `${uid}_${target}`), {
    from: uid,
    to: target,
    fromName: account.displayName,
    fromPhoto: account.photoURL,
    created: serverTimestamp(),
  });
  return { status: 'requested' };
}

async function uidOfCode(code: string): Promise<string | null> {
  const { db } = cloud();
  const snap = await getDoc(doc(db, 'friendCodes', code.trim().toUpperCase())).catch(() => null);
  return snap?.exists() ? (snap.data().uid as string) : null;
}

route('POST /api/friends/requests', async ({ body }) => {
  const b = (body ?? {}) as { userId?: string; code?: string; email?: string };
  if (b.userId) return requestFriend(b.userId);
  if (b.code) {
    const target = await uidOfCode(b.code);
    if (!target) throw notFound('No one has that friend code.');
    return requestFriend(target);
  }
  throw Object.assign(badRequest('Add friends with their friend code or invite link.'), {
    code: 'not_on_gauntlet',
  });
});

route('POST /api/friends/requests/:id/accept', async ({ params }) => {
  const { db, uid, account } = cloud();
  const from = params.id!;
  const req = await getDoc(doc(db, 'friendRequests', `${from}_${uid}`));
  if (!req.exists()) throw notFound('That request is gone.');
  await acceptFriendRequest(
    db,
    uid,
    from,
    account.displayName,
    (req.data().fromName as string) ?? '',
  );
  return { ok: true };
});

/** Unfriend, decline their request, or cancel mine. */
route('DELETE /api/friends/:id', async ({ params }) => {
  const { db, uid } = cloud();
  const other = params.id!;
  await deleteDoc(doc(db, 'friendRequests', `${other}_${uid}`)).catch(() => undefined);
  await deleteDoc(doc(db, 'friendRequests', `${uid}_${other}`)).catch(() => undefined);
  const mine = await getDoc(doc(db, 'users', uid, 'friends', other)).catch(() => null);
  if (mine?.exists()) await removeFriend(db, uid, other);
  return { ok: true };
});

// ---------------------------------------------------------------- invite links

const linkOf = (code: string) => `https://gauntlet.cor925.com/j/${code}`;

route('POST /api/invites', async ({ body }): Promise<Invite> => {
  const { db, uid, account } = cloud();
  const b = (body ?? {}) as { kind?: string; challengeId?: string };
  const far = new Date(Date.now() + 365 * 86_400_000).toISOString();
  if (b.kind === 'challenge' && b.challengeId) {
    const { getChallenge } = await import('./challenges');
    const ch = await getChallenge(b.challengeId);
    if (!ch.inviteCode) throw badRequest('This challenge has no invite link.');
    return { code: ch.inviteCode, kind: 'challenge', url: linkOf(ch.inviteCode), expiresAt: far };
  }
  const code = await ensureFriendProfile(db, uid, account.displayName, account.photoURL);
  return { code, kind: 'friend', url: linkOf(code), expiresAt: far };
});

route('GET /api/invites/:code', async ({ params }): Promise<InvitePreview> => {
  const { db } = cloud();
  const code = params.code!.trim().toUpperCase();
  const inv = await getDoc(doc(db, 'challengeInvites', code)).catch(() => null);
  if (inv?.exists()) {
    const x = inv.data();
    const { metricTitle, metricDef } = await import('@gauntlet/shared');
    const from = x.ownerName ? publicUser(x.ownerUid, x.ownerName) : await getUser(x.ownerUid);
    return {
      code,
      kind: 'challenge',
      from,
      challenge: {
        id: x.challengeId,
        name: x.name,
        metricLabel: metricTitle(metricDef(x.metric), x.scoring),
        startDate: x.startDate,
        endDate: x.endDate,
        showEvents: false,
        stake: x.stake ?? null,
      },
    };
  }
  const owner = await uidOfCode(code);
  if (!owner) throw notFound('That invite link has expired or does not exist.');
  return { code, kind: 'friend', from: await getUser(owner) };
});

route('POST /api/invites/:code/accept', async ({ params }) => {
  const { db, uid } = cloud();
  const code = params.code!.trim().toUpperCase();
  const inv = await getDoc(doc(db, 'challengeInvites', code)).catch(() => null);
  if (inv?.exists()) {
    const challengeId = inv.data().challengeId as string;
    const ownerUid = inv.data().ownerUid as string;
    const { dispatch } = await import('./router');
    // Only members (and invitees) can read a challenge, so someone with just the link joins first
    // (the rules check the code), then reads it and sets up their score.
    const ref = doc(db, 'challenges', challengeId);
    const readable = await getDoc(ref)
      .then(() => true)
      .catch(() => false);
    if (!readable) await updateDoc(ref, { members: arrayUnion(uid), updated: serverTimestamp() });
    try {
      await dispatch('POST', `/api/challenges/${challengeId}/join`, {});
    } catch (err) {
      // A team or a weight target is needed first: open the challenge, which asks for it.
      const c = (err as { code?: string })?.code;
      if (c !== 'needs_team' && c !== 'needs_weight_goal') throw err;
      // Join without a score doc yet: the challenge page asks for the missing setting.
      await updateDoc(doc(db, 'challenges', challengeId), {
        members: arrayUnion(uid),
        updated: serverTimestamp(),
      });
    }
    // Challenge-mates usually want to be friends too.
    if (ownerUid !== uid) await requestFriend(ownerUid).catch(() => undefined);
    return { challengeId };
  }
  const owner = await uidOfCode(code);
  if (!owner) throw notFound('That invite link has expired or does not exist.');
  await requestFriend(owner);
  return { challengeId: null };
});
