import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { QrSheet } from '../components/QrSheet';
import { Empty, ErrorBox, Header, Screen, Toggle, toast } from '../components/ui';
import { useAuth } from '../lib/auth';
import {
  COR925_URLS,
  acceptFriendRequest,
  declineFriendRequest,
  ensureFriendProfile,
  listFriends,
  listIncomingFriendRequests,
  removeFriend,
  sendFriendRequestByCode,
  updateGauntletGrants,
  type Cor925Friend,
  type Cor925FriendRequest,
  type GauntletGrants,
} from '../lib/cor925';
import { cor925State } from '../lib/cor925/storeSession';
import { shareLink } from '../lib/share';

/**
 * Shared Cor925 Friends screen for the Play Store / App Store build.
 * Zero-trust by default: every friend starts with all `grants.gauntlet.*` set to `false`.
 */
export function Cor925FriendsPage() {
  const { user, loginCor925Google } = useAuth();
  const profile = cor925State.profile;
  const db = cor925State.db;
  const isCloud = Boolean(profile?.cloud && db);

  const [myCode, setMyCode] = useState<string | null>(null);
  const [friends, setFriends] = useState<Cor925Friend[]>([]);
  const [requests, setRequests] = useState<Cor925FriendRequest[]>([]);
  const [codeInput, setCodeInput] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const refresh = useCallback(async () => {
    if (!db || !profile?.cloud) return;
    setError(null);
    try {
      const [code, fList, reqs] = await Promise.all([
        ensureFriendProfile(db, profile.uid, profile.displayName || 'You', profile.photoURL),
        listFriends(db, profile.uid),
        listIncomingFriendRequests(db, profile.uid),
      ]);
      setMyCode(code);
      setFriends(fList);
      setRequests(reqs);
    } catch (err) {
      setError(err);
    }
  }, [db, profile]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!isCloud) {
    return (
      <Screen>
        <Header title="Friends" />
        <div className="card stack" style={{ gap: 12 }}>
          <div style={{ fontWeight: 700 }}>Sign in to add friends</div>
          <p className="muted" style={{ fontSize: 14, lineHeight: 1.5, margin: 0 }}>
            Friends are shared across your Cor925 apps (Word, Salt, and Gauntlet). Nothing is shared
            with a friend until you turn on a permission switch for them.
          </p>
          <ErrorBox error={error} />
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await loginCor925Google();
              } catch (err) {
                setError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Signing in…' : 'Sign in with Google (Cor925)'}
          </button>
        </div>
      </Screen>
    );
  }

  const inviteUrl = myCode ? COR925_URLS.friendInvite(myCode) : '';

  async function onAddByCode(e: FormEvent) {
    e.preventDefault();
    if (!db || !profile || !codeInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await sendFriendRequestByCode(
        db,
        profile.uid,
        profile.displayName || user?.displayName || 'Friend',
        profile.photoURL,
        codeInput,
      );
      setCodeInput('');
      toast('Friend request sent');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onToggleGrant(friend: Cor925Friend, key: keyof GauntletGrants, nextVal: boolean) {
    if (!db || !profile) return;
    const nextGrants: GauntletGrants = { ...friend.grants, [key]: nextVal };
    setFriends((list) => list.map((f) => (f.uid === friend.uid ? { ...f, grants: nextGrants } : f)));
    try {
      await updateGauntletGrants(db, profile.uid, friend.uid, nextGrants);
    } catch (err) {
      setError(err);
      void refresh();
    }
  }

  return (
    <Screen>
      <Header title="Friends" />
      <ErrorBox error={error} />

      <div className="card stack" style={{ gap: 10, marginBottom: 16 }}>
        <div className="lbl" style={{ marginTop: 0 }}>
          Your Cor925 Friend Code
        </div>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <code style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.12em' }}>
            {myCode ?? '…'}
          </code>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn ghost"
              disabled={!myCode}
              onClick={() => setQrOpen(true)}
            >
              QR
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!myCode}
              onClick={async () => {
                const res = await shareLink(
                  'Add me on Gauntlet',
                  `Use my Cor925 friend code ${myCode} to compete on Gauntlet.`,
                  inviteUrl,
                );
                if (res === 'copied') toast('Invite link copied');
              }}
            >
              Share
            </button>
          </div>
        </div>
      </div>

      <form onSubmit={onAddByCode} className="row" style={{ gap: 8, marginBottom: 20 }}>
        <label className="input grow">
          <input
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder="Enter 8-char friend code"
            maxLength={8}
            autoCapitalize="characters"
            aria-label="Friend code"
          />
        </label>
        <button type="submit" className="btn primary" disabled={busy || codeInput.trim().length < 8}>
          Add
        </button>
      </form>

      {requests.length > 0 && (
        <>
          <div className="lbl">Incoming Requests</div>
          <div className="stack" style={{ gap: 10, marginBottom: 20 }}>
            {requests.map((r) => (
              <div key={r.id} className="card row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{r.fromName || r.from}</div>
                  <small className="muted">Wants to connect on Cor925</small>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={async () => {
                      if (!db || !profile) return;
                      await declineFriendRequest(db, profile.uid, r.from);
                      await refresh();
                    }}
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={async () => {
                      if (!db || !profile) return;
                      await acceptFriendRequest(
                        db,
                        profile.uid,
                        r.from,
                        profile.displayName || 'You',
                        r.fromName || 'Friend',
                      );
                      toast('Friend added');
                      await refresh();
                    }}
                  >
                    Accept
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="lbl">Your Crew ({friends.length})</div>
      {friends.length === 0 ? (
        <Empty title="No friends yet">
          Share your 8-character Cor925 code to add your crew.
        </Empty>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {friends.map((f) => (
            <div key={f.uid} className="card stack" style={{ gap: 10 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div style={{ fontWeight: 700 }}>{f.name || f.uid}</div>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ fontSize: 12, padding: '4px 10px' }}
                  onClick={async () => {
                    if (!db || !profile) return;
                    await removeFriend(db, profile.uid, f.uid);
                    toast('Friend removed');
                    await refresh();
                  }}
                >
                  Remove
                </button>
              </div>
              <div className="row">
                <div className="grow">
                  <div style={{ fontSize: 14 }}>Challenge invites</div>
                  <small className="muted">Allow them to invite you to private challenges</small>
                </div>
                <Toggle
                  checked={f.grants.challenges}
                  onChange={(on) => onToggleGrant(f, 'challenges', on)}
                  label="Challenge invites"
                />
              </div>
              <div className="row">
                <div className="grow">
                  <div style={{ fontSize: 14 }}>Profile stats &amp; badges</div>
                  <small className="muted">Show your level, XP, and win record</small>
                </div>
                <Toggle
                  checked={f.grants.profileStats}
                  onChange={(on) => onToggleGrant(f, 'profileStats', on)}
                  label="Profile stats"
                />
              </div>
              <div className="row">
                <div className="grow">
                  <div style={{ fontSize: 14 }}>Show Events</div>
                  <small className="muted">Allow sanitized workout summaries in challenges</small>
                </div>
                <Toggle
                  checked={f.grants.events}
                  onChange={(on) => onToggleGrant(f, 'events', on)}
                  label="Show Events"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {qrOpen && inviteUrl && (
        <QrSheet
          url={inviteUrl}
          title="Add me on Gauntlet"
          expiresAt=""
          onClose={() => setQrOpen(false)}
        />
      )}
    </Screen>
  );
}
