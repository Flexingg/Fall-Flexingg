/**
 * The one-time cards under Today's challenge: your month / year in review and any limited-time
 * badge you're going for. They are quiet, plain cards you can close with the x (gone for good,
 * until a new month, year or badge brings a new one) or pin with a long press (they stay until you
 * unpin). Closed ones are still on Me ("Looking back") and Badges, and "Show dismissed" brings
 * them back here.
 */
import {
  hiddenHomeCards,
  homeCardId,
  monthName,
  reviewsToOffer,
  todayIn,
  visibleHomeCards,
} from '@gauntlet/shared';
import type { HomeCardsOp } from '@gauntlet/shared';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { useAuth } from '../lib/auth';
import { useBadgeCatalog } from '../lib/badgeQueries';
import { endsText, isLimitedRunning, progressPct } from '../lib/badges';
import { useHomeCards } from '../lib/homeCardsQueries';
import { useReviewList } from '../lib/reviewQueries';
import { useLongPress } from '../lib/useLongPress';
import { useSheetDrag } from '../lib/useSheetDrag';
import { BadgeIcon, medalOf } from './BadgeIcon';
import { BadgeSheet } from './BadgeSheet';
import { Icon } from './Icon';
import { SheetHandle } from './SheetHandle';
import '../styles/badges.css';
import '../styles/home.css';

/** At most this many unpinned limited-time cards at once, soonest ending first. */
const MAX_LIMITED = 2;

export function TodayCards() {
  const { user } = useAuth();
  const reviews = useReviewList(!!user);
  const catalog = useBadgeCatalog(user?.id ?? '', !!user);
  const { state, change } = useHomeCards(!!user);
  const [open, setOpen] = useState<string | null>(null);
  if (!user || !state) return null;

  const today = todayIn(user.timezone);
  const offer = reviewsToOffer(today);
  const monthId = offer.month && reviews.data?.months.includes(offer.month) ? offer.month : null;
  const yearId = offer.year && reviews.data?.years.includes(offer.year) ? offer.year : null;
  const running = (catalog.data?.badges ?? [])
    .filter((b) => isLimitedRunning(b, today))
    .sort((a, b) => a.window!.end.localeCompare(b.window!.end));

  const reviewIds = [
    ...(monthId ? [homeCardId.month(monthId)] : []),
    ...(yearId ? [homeCardId.year(yearId)] : []),
  ];
  const badgeIds = running.map((b) => homeCardId.badge(b.key));
  const offered = [...reviewIds, ...badgeIds];
  // Pinned reviews stay after their week is over; pinned badges until they end.
  const pinnedReviews = [
    ...(reviews.data?.months ?? []).map(homeCardId.month),
    ...(reviews.data?.years ?? []).map(homeCardId.year),
  ];
  let limitedShown = 0;
  const cards = visibleHomeCards(offered, [...pinnedReviews, ...badgeIds], state).filter((c) => {
    if (!c.id.startsWith('badge:') || c.pinned) return true;
    return ++limitedShown <= MAX_LIMITED;
  });
  const hidden = hiddenHomeCards(offered, state);

  const reviewCard = (id: string) => {
    const [, kind, period] = id.split(':') as [string, 'month' | 'year', string];
    const title =
      kind === 'month'
        ? `Your ${monthName(Number(period.slice(5)))} in review`
        : `Your ${period} in review`;
    return (
      <Link to={`/review/${period}`} className="tc-main" data-testid="review-card">
        <span className="tc-icon">
          <Icon name="trends" size={20} />
        </span>
        <span className="grow">
          <small className="tc-kick">
            {kind === 'month' ? 'Month in review' : 'Year in review'}
          </small>
          <b className="tc-title">{title}</b>
        </span>
        <Icon name="chevron" size={16} />
      </Link>
    );
  };

  const badgeCard = (id: string) => {
    const b = running.find((x) => homeCardId.badge(x.key) === id);
    if (!b) return null;
    const pct = Math.round(progressPct(b) * 100);
    return (
      <button
        className="bd-limited-card tc-main"
        onClick={() => setOpen(b.key)}
        data-testid="limited-badge"
        aria-label={`Limited time: ${b.name}. ${endsText(b.window!, today)}`}
      >
        <BadgeIcon icon={b.icon} imageUrl={b.imageUrl} medal={medalOf(b)} size="md" />
        <div className="grow">
          <small className="bd-limited-kick">Limited time</small>
          <b className="ellipsis">{b.name}</b>
          <div className="track" aria-hidden>
            <i style={{ width: `${pct}%` }} />
          </div>
          <small>
            {b.progress ? `${b.progress.label} · ` : ''}
            <span className="bd-ends">{endsText(b.window!, today)}</span>
          </small>
        </div>
      </button>
    );
  };

  return (
    <>
      {cards.map((c) => {
        const inner = c.id.startsWith('review:') ? reviewCard(c.id) : badgeCard(c.id);
        return (
          inner && (
            <CardChrome key={c.id} id={c.id} pinned={c.pinned} change={change}>
              {inner}
            </CardChrome>
          )
        );
      })}
      {hidden.length > 0 && (
        <button
          className="tc-restore"
          data-testid="restore-cards"
          onClick={() => change({ restore: hidden })}
        >
          Show {hidden.length} dismissed {hidden.length === 1 ? 'card' : 'cards'}
        </button>
      )}
      {open && catalog.data && (
        <BadgeSheet
          badgeKey={open}
          userId={user.id}
          initial={catalog.data.badges.find((b) => b.key === open)}
          showcase={catalog.data.showcase}
          level={catalog.data.level.level}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** One card's frame: the quiet x (or pin, when pinned) and the long-press menu. */
function CardChrome({
  id,
  pinned,
  change,
  children,
}: {
  id: string;
  pinned: boolean;
  change: (op: HomeCardsOp) => void;
  children: React.ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const press = useLongPress(() => setMenu(true));
  return (
    <div
      className={`tc${pinned ? ' pinned' : ''}`}
      data-testid="today-card"
      data-card={id}
      {...press}
    >
      {children}
      {pinned ? (
        <button
          className="tc-x on"
          aria-label="Unpin this card"
          data-testid="unpin-card"
          onClick={() => change({ unpin: [id] })}
        >
          <Icon name="pin" size={14} />
        </button>
      ) : (
        <button
          className="tc-x"
          aria-label="Dismiss this card"
          data-testid="dismiss-card"
          onClick={() => change({ dismiss: [id] })}
        >
          <Icon name="close" size={14} />
        </button>
      )}
      {menu && <CardMenu pinned={pinned} id={id} change={change} onClose={() => setMenu(false)} />}
    </div>
  );
}

function CardMenu({
  id,
  pinned,
  change,
  onClose,
}: {
  id: string;
  pinned: boolean;
  change: (op: HomeCardsOp) => void;
  onClose: () => void;
}) {
  const drag = useSheetDrag(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const run = (op: HomeCardsOp) => {
    change(op);
    onClose();
  };
  return createPortal(
    <div
      ref={drag.overlayRef}
      className="bd-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Card options"
      data-testid="card-menu"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div ref={drag.sheetRef} className="bd-sheet stack tc-menu">
        <SheetHandle drag={drag} />
        {pinned ? (
          <button className="tc-opt" onClick={() => run({ unpin: [id] })}>
            <Icon name="pin" size={18} /> Unpin from Today
          </button>
        ) : (
          <>
            <button className="tc-opt" onClick={() => run({ pin: [id] })}>
              <Icon name="pin" size={18} /> Keep on Today
            </button>
            <button className="tc-opt" onClick={() => run({ dismiss: [id] })}>
              <Icon name="close" size={18} /> Dismiss
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
