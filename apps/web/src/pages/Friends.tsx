import { ordinal, type Invite } from '@gauntlet/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon';
import { LevelChip } from '../components/LevelChip';
import { Avatar, Empty, ErrorBox, Header, Screen, Seg, toast } from '../components/ui';
import { SkeletonList } from '../components/Skeleton';
import { del, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { timeAgo } from '../lib/format';
import { useFriends } from '../lib/queries';
import { shareLink } from '../lib/share';
import { QrSheet } from '../components/QrSheet';
import { invalidateSyncedData } from '../lib/syncedData';

export function FriendsPage() {
  const q = useFriends();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [tab, setTab] = useState<'crew' | 'requests'>('crew');
  const [code, setCode] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [qr, setQr] = useState(false);
  const incoming = q.data?.requests.filter((r) => r.direction === 'incoming') ?? [];
  const outgoing = q.data?.requests.filter((r) => r.direction === 'outgoing') ?? [];

  async function getInvite() {
    const inv = invite ?? (await post<Invite>('/api/invites', { kind: 'friend' }));
    setInvite(inv);
    return inv;
  }

  async function share() {
    try {
      const inv = await getInvite();
      const r = await shareLink(
        'Join me on Gauntlet',
        `${user?.displayName} wants to compete with you on Gauntlet.`,
        inv.url,
      );
      if (r === 'copied') toast('Invite link copied');
    } catch (err) {
      setError(err);
    }
  }

  async function showQr() {
    try {
      await getInvite();
      setQr(true);
    } catch (err) {
      setError(err);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!c) return;
    setError(null);
    try {
      const r = await post<{ status: string }>('/api/friends/requests', { code: c });
      toast(r.status === 'friends' ? "You're now friends" : 'Request sent');
      setCode('');
      setAdding(false);
      await invalidateSyncedData(qc);
    } catch (err) {
      setError(err);
    }
  }

  async function respond(userId: string, accept: boolean) {
    try {
      if (accept) await post(`/api/friends/requests/${userId}/accept`);
      else await del(`/api/friends/${userId}`);
      await invalidateSyncedData(qc);
    } catch (err) {
      setError(err);
    }
  }

  return (
    <Screen>
      <Header
        title="Friends"
        action={
          <button
            className="av lead"
            style={{ width: 36, height: 36 }}
            onClick={() => setAdding((a) => !a)}
            aria-label="Add friend"
            aria-expanded={adding}
          >
            <Icon name={adding ? 'close' : 'plus'} size={20} strokeWidth={2.5} />
          </button>
        }
      />
      {adding && (
        <form onSubmit={add} className="stack" style={{ marginBottom: 14 }}>
          <label className="input">
            <input
              placeholder="Friend code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              autoFocus
              autoCapitalize="characters"
              autoComplete="off"
              aria-label="Friend code"
            />
            <button className="btn sm" style={{ width: 'auto' }}>
              Add
            </button>
          </label>
          <small className="muted">
            Ask a friend for the code on their Friends screen, or send them your invite link below.
          </small>
        </form>
      )}
      <Seg
        label="Show"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'crew', label: `Crew · ${q.data?.friends.length ?? 0}` },
          { value: 'requests', label: `Requests · ${incoming.length}` },
        ]}
      />
      <div style={{ height: 14 }} />
      <ErrorBox error={q.error ?? error} />
      {q.isPending && <SkeletonList rows={5} />}

      {q.data &&
        tab === 'crew' &&
        (q.data.friends.length ? (
          <div className="list">
            {q.data.friends.map((f) => (
              <Link key={f.id} to={`/u/${f.id}`} className="item">
                <Avatar user={f} size={42} />
                <div className="grow">
                  <div className="t">
                    {f.displayName}
                    <LevelChip level={f.level} />
                  </div>
                  <small className="ellipsis">
                    {f.status ?? `Synced ${timeAgo(f.lastSyncedAt)}`}
                  </small>
                </div>
                {f.sharedRank && <span className="pill">{ordinal(f.sharedRank)}</span>}
                <i
                  className={`dot${f.online ? '' : ' off'}`}
                  aria-label={f.online ? 'Recently active' : 'Inactive'}
                />
                <Icon name="chevron" size={16} />
              </Link>
            ))}
          </div>
        ) : (
          <div className="list">
            <Empty title="No crew yet">
              Share your invite link. Anyone who joins with it becomes your friend.
            </Empty>
          </div>
        ))}

      {q.data && tab === 'requests' && (
        <div className="list">
          {incoming.length === 0 && outgoing.length === 0 && <Empty title="No requests" />}
          {incoming.map((r) => (
            <div key={r.id} className="item">
              <Link to={`/u/${r.user.id}`} className="row grow" style={{ gap: 12, minWidth: 0 }}>
                <Avatar user={r.user} size={42} />
                <div className="grow">
                  <div className="t">{r.user.displayName}</div>
                  <small>Wants to be friends</small>
                </div>
              </Link>
              <button className="btn sm" onClick={() => respond(r.user.id, true)}>
                Accept
              </button>
              <button
                className="btn sm secondary"
                onClick={() => respond(r.user.id, false)}
                aria-label="Decline"
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
          {outgoing.map((r) => (
            <div key={r.id} className="item">
              <Link to={`/u/${r.user.id}`} className="row grow" style={{ gap: 12, minWidth: 0 }}>
                <Avatar user={r.user} size={42} />
                <div className="grow">
                  <div className="t">{r.user.displayName}</div>
                  <small>Request sent</small>
                </div>
              </Link>
              <button className="btn sm secondary" onClick={() => respond(r.user.id, false)}>
                Cancel
              </button>
            </div>
          ))}
        </div>
      )}

      <button className="hero" style={{ marginTop: 14 }} onClick={share}>
        <div className="badge">
          <Icon name="share" />
        </div>
        <div className="grow">
          <small>Invite link</small>
          <b className="ellipsis">
            {invite ? invite.url.replace(/^https?:\/\//, '') : 'Share your invite'}
          </b>
        </div>
      </button>
      <button className="btn secondary" style={{ marginTop: 8 }} onClick={showQr}>
        Show QR code
      </button>
      {qr && invite && (
        <QrSheet
          title={`Add ${user?.displayName ?? 'me'} as a friend`}
          url={invite.url}
          expiresAt={invite.expiresAt}
          onClose={() => setQr(false)}
        />
      )}
    </Screen>
  );
}
