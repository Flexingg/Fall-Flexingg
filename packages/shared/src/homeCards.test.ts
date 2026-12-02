import { describe, expect, it } from 'vitest';
import {
  applyHomeCardsOp,
  EMPTY_HOME_CARDS,
  hiddenHomeCards,
  homeCardId,
  visibleHomeCards,
} from './homeCards.js';

const nov = homeCardId.month('2026-11');
const dec = homeCardId.month('2026-12');
const year = homeCardId.year('2026');

describe('which Today cards show', () => {
  it('shows everything on offer by default', () => {
    expect(visibleHomeCards([nov, year], [], EMPTY_HOME_CARDS).map((c) => c.id)).toEqual([
      nov,
      year,
    ]);
  });
  it('hides a dismissed card, and a new period is a new card', () => {
    const s = applyHomeCardsOp(EMPTY_HOME_CARDS, { dismiss: [nov] });
    expect(visibleHomeCards([nov, year], [], s).map((c) => c.id)).toEqual([year]);
    expect(visibleHomeCards([dec, year], [], s).map((c) => c.id)).toEqual([dec, year]);
    expect(hiddenHomeCards([nov, year], s)).toEqual([nov]);
  });
  it('keeps a pinned card even outside its offer window, first in the list', () => {
    const s = applyHomeCardsOp(EMPTY_HOME_CARDS, { pin: [nov] });
    expect(visibleHomeCards([year], [nov], s)).toEqual([
      { id: nov, pinned: true },
      { id: year, pinned: false },
    ]);
    // Not available any more (review gone): not shown.
    expect(visibleHomeCards([year], [], s).map((c) => c.id)).toEqual([year]);
  });
  it("can't dismiss while pinned; pin undoes a dismissal", () => {
    let s = applyHomeCardsOp(EMPTY_HOME_CARDS, { pin: [nov] });
    s = applyHomeCardsOp(s, { dismiss: [nov] });
    expect(s).toEqual({ dismissed: [], pinned: [nov] });
    s = applyHomeCardsOp(s, { unpin: [nov] });
    s = applyHomeCardsOp(s, { dismiss: [nov] });
    expect(s.dismissed).toEqual([nov]);
    s = applyHomeCardsOp(s, { pin: [nov] });
    expect(s).toEqual({ dismissed: [], pinned: [nov] });
  });
  it('keeps the newest 100', () => {
    const ids = Array.from({ length: 130 }, (_, i) => `c${i}`);
    const s = applyHomeCardsOp(EMPTY_HOME_CARDS, { dismiss: ids });
    expect(s.dismissed).toHaveLength(100);
    expect(s.dismissed[0]).toBe('c30');
  });
});
