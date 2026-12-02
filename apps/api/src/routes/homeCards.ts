/**
 * Which one-time cards on Today (reviews, limited-time badges) this person dismissed or pinned, so
 * it follows them between phones. Stored per user in server_state (no schema change); changes come
 * as small operations (see shared/homeCards.ts) so two devices merge instead of overwriting. The
 * demo account may use it: it only touches its own choices.
 */
import {
  applyHomeCardsOp,
  homeCardsOpSchema,
  normalizeHomeCards,
  type HomeCards,
} from '@gauntlet/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { requireUser } from '../auth.js';
import { serverState } from '../db/schema.js';

export const homeCardsKey = (userId: string) => `home_cards:${userId}`;

export function homeCardsRoutes(app: FastifyInstance, ctx: AppContext) {
  const auth = { preHandler: requireUser(ctx) };

  app.get('/api/me/home-cards', auth, async (req): Promise<HomeCards> => {
    const [row] = await ctx.db
      .select()
      .from(serverState)
      .where(eq(serverState.key, homeCardsKey(req.userId)));
    return normalizeHomeCards(row?.value);
  });

  app.post('/api/me/home-cards', auth, async (req): Promise<HomeCards> => {
    const op = homeCardsOpSchema.parse(req.body);
    const key = homeCardsKey(req.userId);
    // One transaction with a row lock, so two quick taps from two devices both land.
    return ctx.db.transaction(async (tx) => {
      await tx
        .insert(serverState)
        .values({ key, value: normalizeHomeCards(null), updatedAt: ctx.now() })
        .onConflictDoNothing();
      const [row] = await tx
        .select()
        .from(serverState)
        .where(eq(serverState.key, key))
        .for('update');
      const next = applyHomeCardsOp(normalizeHomeCards(row?.value), op);
      await tx
        .update(serverState)
        .set({ value: next, updatedAt: ctx.now() })
        .where(eq(serverState.key, key));
      return next;
    });
  });
}
