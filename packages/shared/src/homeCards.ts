/**
 * The one-time cards on Today (month / year in review, limited-time badges): which ones the person
 * dismissed and which they pinned. A dismissed card never comes back; a new period or a new badge
 * has a new id, so it shows once. A pinned card stays until unpinned and can't be dismissed while
 * pinned. Changes are sent as small operations so two phones don't overwrite each other's choices.
 */
import { z } from 'zod';

/** How many ids of each kind are kept; the oldest go first. */
export const HOME_CARDS_MAX = 100;

export interface HomeCards {
  /** Card ids the person closed. Oldest first. */
  dismissed: string[];
  /** Card ids the person keeps on Today. */
  pinned: string[];
}

export const EMPTY_HOME_CARDS: HomeCards = { dismissed: [], pinned: [] };

/** Card ids: "review:month:2026-11", "review:year:2026", "badge:<badge key>". */
export const homeCardId = {
  month: (period: string) => `review:month:${period}`,
  year: (year: string) => `review:year:${year}`,
  badge: (key: string) => `badge:${key}`,
};

const idSchema = z.string().min(1).max(120);
const idsSchema = z.array(idSchema).max(HOME_CARDS_MAX).optional();

export const homeCardsOpSchema = z.object({
  dismiss: idsSchema,
  restore: idsSchema,
  pin: idsSchema,
  unpin: idsSchema,
});
export type HomeCardsOp = z.infer<typeof homeCardsOpSchema>;

const cap = (ids: string[]) => ids.slice(-HOME_CARDS_MAX);
const uniq = (ids: string[]) => [...new Set(ids)];

/** Clean up whatever was stored (older versions, hand edits): strings only, no repeats, capped. */
export function normalizeHomeCards(raw: unknown): HomeCards {
  const r = (raw ?? {}) as Partial<Record<keyof HomeCards, unknown>>;
  const list = (v: unknown) =>
    cap(uniq(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []));
  const pinned = list(r.pinned);
  return { dismissed: list(r.dismissed).filter((id) => !pinned.includes(id)), pinned };
}

/**
 * Apply one change. Order: unpin and restore first, then pin, then dismiss, so "unpin + dismiss"
 * in one go closes a card. Pinning a dismissed card brings it back; dismissing a pinned one does
 * nothing.
 */
export function applyHomeCardsOp(state: HomeCards, op: HomeCardsOp): HomeCards {
  let pinned = state.pinned.filter((id) => !op.unpin?.includes(id));
  let dismissed = state.dismissed.filter((id) => !op.restore?.includes(id));
  for (const id of op.pin ?? []) {
    dismissed = dismissed.filter((d) => d !== id);
    pinned = [...pinned.filter((p) => p !== id), id];
  }
  for (const id of op.dismiss ?? []) {
    if (pinned.includes(id)) continue;
    dismissed = [...dismissed.filter((d) => d !== id), id];
  }
  return { dismissed: cap(dismissed), pinned: cap(pinned) };
}

export interface HomeCardView {
  id: string;
  pinned: boolean;
}

/**
 * What Today shows. `offered` is every card that is on offer right now (this month's review, a
 * running badge...); `pinnedAvailable` is pinned cards that can still be shown outside their
 * offer window (a review that exists, a badge still running). Pinned come first.
 */
export function visibleHomeCards(
  offered: string[],
  pinnedAvailable: string[],
  state: HomeCards,
): HomeCardView[] {
  const pinned = state.pinned.filter((id) => pinnedAvailable.includes(id) || offered.includes(id));
  const rest = offered.filter((id) => !pinned.includes(id) && !state.dismissed.includes(id));
  return [
    ...pinned.map((id) => ({ id, pinned: true })),
    ...rest.map((id) => ({ id, pinned: false })),
  ];
}

/** How many on-offer cards are hidden by a dismissal (for "Bring back 2 hidden cards"). */
export function hiddenHomeCards(offered: string[], state: HomeCards): string[] {
  return offered.filter((id) => state.dismissed.includes(id));
}
