import { Link } from 'react-router';
import { ChallengeHero } from '../components/Feed';
import { Icon } from '../components/Icon';
import { RingCard } from '../components/RingCard';
import { LevelPill } from '../components/TodayBadges';
import { Avatar, ErrorBox, Screen } from '../components/ui';
import { SkeletonCard, SkeletonLine } from '../components/Skeleton';
import { useAuth } from '../lib/auth';
import { useSyncNow } from '../lib/freshness';
import { isNative, platform } from '../lib/platform';
import { fmtInt, fmtQty, timeAgo, unitLabel } from '../lib/format';
import { useToday } from '../lib/queries';
import { useUnreadCount } from '../lib/notifyQueries';
import { ringsOfToday } from '@gauntlet/shared';
import '../styles/home.css';
import '../styles/notify.css';
import { TodayCards } from '../components/TodayCards';

export function TodayPage() {
  const { user, mode } = useAuth();
  // Trying the app without an account: no friends, challenges or notifications.
  const noAccount = mode === 'local';
  const today = useToday();
  const unread = useUnreadCount(!noAccount);
  const unreadCount = unread.data?.count ?? 0;
  const { busy: syncing, sync } = useSyncNow();

  const m = today.data?.metrics ?? [];
  return (
    <Screen>
      <div className="hd">
        <h1>Today</h1>
        <div className="hd-actions">
          {!noAccount && (
            <Link
              to="/notifications"
              className="bell-btn"
              aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            >
              <Icon name="bell" size={20} />
              {unreadCount > 0 && (
                <span className="bell-badge" data-testid="bell-count">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>
          )}
          {!noAccount && <LevelPill />}
          <Link to="/me" aria-label="Profile">
            {user && <Avatar user={user} size={36} me />}
          </Link>
        </div>
      </div>
      <ErrorBox error={today.error} />
      {today.data && !today.data.hasSources && <ConnectSourceHero />}
      {today.isPending ? (
        <SkeletonCard>
          <div className="row" style={{ gap: 16 }}>
            <SkeletonLine width={110} height={110} style={{ borderRadius: '50%' }} />
            <div className="grow stack" style={{ gap: 14 }}>
              <SkeletonLine />
              <SkeletonLine />
              <SkeletonLine />
            </div>
          </div>
        </SkeletonCard>
      ) : (
        today.data && <RingCard rings={ringsOfToday(today.data)} />
      )}

      <div style={{ marginTop: 12 }}>
        {noAccount ? (
          <Link to="/challenges" className="hero calm">
            <div className="badge">
              <Icon name="trophy" />
            </div>
            <div className="grow">
              <small>Friends &amp; challenges</small>
              <b>Sign in to compete</b>
            </div>
          </Link>
        ) : today.data?.featured ? (
          <ChallengeHero c={today.data.featured} />
        ) : today.isSuccess && today.data.hasSources ? (
          <Link to="/c/new" className="hero calm">
            <div className="badge">
              <Icon name="plus" />
            </div>
            <div className="grow">
              <small>No active challenge</small>
              <b>Throw down the gauntlet</b>
            </div>
          </Link>
        ) : null}
      </div>

      {!noAccount && <TodayCards />}

      <div className="lbl">
        <span>Today</span>
        <button
          onClick={() => void sync()}
          disabled={syncing}
          aria-label="Sync now"
          className="row sync-btn"
          style={{ gap: 5 }}
        >
          <Icon name="refresh" size={14} className={syncing ? 'spin' : undefined} />
          {syncing ? 'Syncing…' : `Synced ${timeAgo(today.data?.lastSyncedAt)}`}
        </button>
      </div>
      <div className="list">
        {m.map((x) => (
          <div key={x.key} className="item" style={{ minHeight: 52 }}>
            <span className="grow t">{x.label}</span>
            <span className="v num">
              {x.value == null
                ? '–'
                : x.key === 'distance'
                  ? fmtQty(x.value, x.unit, 1, false)
                  : fmtInt(x.value)}
              {x.unit && x.value != null ? ` ${unitLabel(x.unit)}` : ''}
            </span>
          </div>
        ))}
      </div>
    </Screen>
  );
}

/** Nothing has come in from the phone yet: point at Health Connect / Apple Health. */
function ConnectSourceHero() {
  const name = platform === 'ios' ? 'Apple Health' : 'Health Connect';
  return (
    <Link to="/sources" className="hero" style={{ marginBottom: 12 }}>
      <div className="badge">
        <Icon name="link" />
      </div>
      <div className="grow">
        <small>No data coming in yet</small>
        <b>{isNative ? `Turn on ${name}` : 'Open Gauntlet on your phone'}</b>
      </div>
    </Link>
  );
}
