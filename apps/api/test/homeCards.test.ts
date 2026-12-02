import type { HomeCards } from '@gauntlet/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serverState } from '../src/db/schema.js';
import { setup, type Harness } from './notifyHarness.js';

let h: Harness;
beforeAll(async () => {
  h = await setup(['ann', 'ben']);
});
afterAll(() => h.close());

const get = (who: string) => h.call<HomeCards>(who, 'GET', '/api/me/home-cards');
const send = (who: string, body: unknown) =>
  h.call<HomeCards>(who, 'POST', '/api/me/home-cards', body);

describe('Today cards: dismissed and pinned', () => {
  it('starts empty for someone who never touched it', async () => {
    expect(await get('ann')).toEqual({ dismissed: [], pinned: [] });
  });

  it('keeps dismissals and pins, and merges changes instead of overwriting', async () => {
    await send('ann', { dismiss: ['review:month:2026-11'] });
    const next = await send('ann', { dismiss: ['review:year:2026'], pin: ['badge:early-winter'] });
    expect(next).toEqual({
      dismissed: ['review:month:2026-11', 'review:year:2026'],
      pinned: ['badge:early-winter'],
    });
    expect(await get('ann')).toEqual(next);
  });

  it('cannot dismiss a pinned card; pinning brings a dismissed card back', async () => {
    const a = await send('ann', { dismiss: ['badge:early-winter'] });
    expect(a.pinned).toContain('badge:early-winter');
    expect(a.dismissed).not.toContain('badge:early-winter');
    const b = await send('ann', { pin: ['review:year:2026'] });
    expect(b.dismissed).not.toContain('review:year:2026');
    expect(b.pinned).toContain('review:year:2026');
    const c = await send('ann', { unpin: ['review:year:2026'], dismiss: ['review:year:2026'] });
    expect(c.dismissed).toContain('review:year:2026');
    const d = await send('ann', { restore: ['review:year:2026'] });
    expect(d.dismissed).not.toContain('review:year:2026');
  });

  it("is private: other people's choices are separate", async () => {
    expect(await get('ben')).toEqual({ dismissed: [], pinned: [] });
    await send('ben', { dismiss: ['x'] });
    expect((await get('ann')).dismissed).not.toContain('x');
  });

  it('needs sign-in and rejects bad input', async () => {
    expect((await h.raw(null, 'GET', '/api/me/home-cards')).statusCode).toBe(401);
    expect((await h.raw('ann', 'POST', '/api/me/home-cards', { dismiss: [''] })).statusCode).toBe(
      400,
    );
    expect((await h.raw('ann', 'POST', '/api/me/home-cards', { dismiss: [1] })).statusCode).toBe(
      400,
    );
    const tooMany = Array.from({ length: 101 }, (_, i) => `c${i}`);
    expect(
      (await h.raw('ann', 'POST', '/api/me/home-cards', { dismiss: tooMany })).statusCode,
    ).toBe(400);
  });

  it('keeps only the newest 100 and survives odd stored data', async () => {
    for (let i = 0; i < 3; i++)
      await send('ben', { dismiss: Array.from({ length: 50 }, (_, j) => `old:${i}:${j}`) });
    const s = await get('ben');
    expect(s.dismissed).toHaveLength(100);
    expect(s.dismissed.at(-1)).toBe('old:2:49');
    expect(s.dismissed).not.toContain('old:0:0');
    await h.ctx.db
      .update(serverState)
      .set({ value: { dismissed: ['a', 'a', 5], pinned: 'nope' } })
      .where(eq(serverState.key, `home_cards:${h.ids.ben}`));
    expect(await get('ben')).toEqual({ dismissed: ['a'], pinned: [] });
  });

  it('goes with the account when it is deleted', async () => {
    expect((await h.raw('ben', 'DELETE', '/api/me')).statusCode).toBe(200);
    const left = await h.ctx.db
      .select()
      .from(serverState)
      .where(eq(serverState.key, `home_cards:${h.ids.ben}`));
    expect(left).toHaveLength(0);
  });
});
