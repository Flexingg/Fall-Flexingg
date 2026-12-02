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
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { useAuth } from '../lib/auth';
import { useBadgeCatalog } from '../lib/badgeQueries';
import { endsText, isLimitedRunning, progressPct } from '../lib/badges';
import { useHomeCards } from '../lib/homeCardsQueries';
import { useReviewList } from '../lib/reviewQueries';
import { prefersReducedMotion } from '../lib/motion';
import { toast } from '../lib/toast';
import { UNDO_MS } from '../lib/undo';
import { useCardSwipe } from '../lib/useCardSwipe';
import { useLongPress } from '../lib/useLongPress';
import { useSheetDrag } from '../lib/useSheetDrag';
import { BadgeIcon, medalOf } from './BadgeIcon';
import { BadgeSheet } from './BadgeSheet';
import { Icon } from './Icon';
import { SheetHandle } from './SheetHandle';
import '../styles/badges.css';
import '../styles/home.css';
import '../styles/swipe.css';

/** At most this many unpinned limited-time cards at once, soonest ending first. */
const MAX_LIMITED = 2;
/** The swiped card(s) slide off, then the gap closes. */
const OUT_MS = 180;
const COLLAPSE_MS = 200;

/** Cards leaving after a swipe: which, which way, and whether it is the slide or the gap closing. */
interface Exit {
  ids: string[];
  dir: 1 | -1;
  all: boolean;
  phase: 'out' | 'collapse';
}

export function TodayCards() {
  const { user } = useAuth();
  const reviews = useReviewList(!!user);
  const catalog = useBadgeCatalog(user?.id ?? '', !!user);
  const { state, change } = useHomeCards(!!user);
  const [open, setOpen] = useState<string | null>(null);
  const [exit, setExit] = useState<Exit | null>(null);
  const finishExit = useRef<(() => void) | null>(null);
  const exitTimers = useRef<number[]>([]);
  // Leaving the screen mid-exit still saves the dismissal.
  useEffect(() => {
    const timers = exitTimers.current;
    return () => {
      timers.forEach(clearTimeout);
      finishExit.current?.();
    };
  }, []);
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

  /** A swipe was let go far enough: slide the card (or every unpinned card) out, then dismiss. */
  const swipeAway = (id: string, end: 'dismiss' | 'all', dir: 1 | -1) => {
    if (finishExit.current) return;
    const ids = end === 'all' ? cards.filter((c) => !c.pinned).map((c) => c.id) : [id];
    const done = () => {
      finishExit.current = null;
      setExit(null);
      change({ dismiss: ids });
      toast(ids.length === 1 ? 'Card dismissed' : `${ids.length} cards dismissed`, {
        duration: UNDO_MS,
        action: { label: 'Undo', onClick: () => change({ restore: ids }) },
      });
    };
    if (prefersReducedMotion()) return done();
    finishExit.current = done;
    setExit({ ids, dir, all: end === 'all', phase: 'out' });
    exitTimers.current.push(
      window.setTimeout(() => setExit((x) => x && { ...x, phase: 'collapse' }), OUT_MS),
      window.setTimeout(() => {
        exitTimers.current = [];
        finishExit.current?.();
      }, OUT_MS + COLLAPSE_MS),
    );
  };
  const unpinnedCount = cards.filter((c) => !c.pinned).length;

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
            <CardChrome
              key={c.id}
              id={c.id}
              pinned={c.pinned}
              change={change}
              canAll={unpinnedCount > 1}
              exit={exit?.ids.includes(c.id) ? exit : null}
              onSwipe={(end, dir) => swipeAway(c.id, end, dir)}
            >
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

/**
 * One card's frame: the quiet x (or pin, when pinned), the long-press menu and the swipe. The
 * card itself (`tc-slide`) moves; the cue ("Dismiss", "Dismiss all", "Pinned") waits behind it.
 */
function CardChrome({
  id,
  pinned,
  change,
  canAll,
  exit,
  onSwipe,
  children,
}: {
  id: string;
  pinned: boolean;
  change: (op: HomeCardsOp) => void;
  canAll: boolean;
  exit: Exit | null;
  onSwipe: (end: 'dismiss' | 'all', dir: 1 | -1) => void;
  children: React.ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const press = useLongPress(() => setMenu(true));
  const swipe = useCardSwipe({ pinned, canAll, onRelease: onSwipe });
  const box = useRef<HTMLDivElement | null>(null);
  // Close the gap: pin the height down in pixels first so it can animate to nothing.
  const closing = exit?.phase === 'collapse';
  useLayoutEffect(() => {
    const el = box.current;
    if (!closing || !el) return;
    el.style.height = `${el.offsetHeight}px`;
    el.style.marginTop = getComputedStyle(el).marginTop;
    void el.offsetHeight;
    el.style.height = '0px';
    el.style.marginTop = '0px';
  }, [closing]);
  return (
    <div
      ref={(el) => {
        box.current = el;
        swipe.frameRef.current = el;
      }}
      className={`tc${pinned ? ' pinned' : ''}`}
      data-testid="today-card"
      data-card={id}
      data-exit={exit ? (exit.all ? 'all' : 'one') : undefined}
      data-exit-dir={exit?.dir}
      data-phase={exit?.phase}
      {...press}
    >
      <div className="tc-cue" aria-hidden>
        <span className="tc-cue-one">
          <Icon name="close" size={16} /> Dismiss
        </span>
        <span className="tc-cue-all">
          <Icon name="close" size={16} /> Dismiss all
        </span>
        <span className="tc-cue-pinned">
          <Icon name="pin" size={16} /> Pinned
        </span>
      </div>
      <div ref={swipe.slideRef} className="tc-slide" data-testid="card-slide" {...swipe.bind}>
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
      </div>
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
