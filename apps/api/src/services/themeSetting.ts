/**
 * A person's theme colour (hue + vividness). There is no column for it, so it lives in the small
 * key/value table server_state under `theme:<userId>`; reading it back re-validates, so a bad or
 * old value just means "the original colour". Removed with the account (see deleteAccount.ts).
 */
import { parseTheme, type ThemePref } from '@gauntlet/shared';
import { eq } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import { serverState } from '../db/schema.js';

const key = (userId: string) => `theme:${userId}`;

export async function getTheme(ctx: AppContext, userId: string): Promise<ThemePref | null> {
  const [row] = await ctx.db
    .select()
    .from(serverState)
    .where(eq(serverState.key, key(userId)));
  return row ? parseTheme(row.value) : null;
}

/** Save a colour, or null to go back to the original. */
export async function saveTheme(
  ctx: AppContext,
  userId: string,
  theme: ThemePref | null,
): Promise<void> {
  if (!theme) {
    await ctx.db.delete(serverState).where(eq(serverState.key, key(userId)));
    return;
  }
  await ctx.db
    .insert(serverState)
    .values({ key: key(userId), value: theme, updatedAt: ctx.now() })
    .onConflictDoUpdate({ target: serverState.key, set: { value: theme, updatedAt: ctx.now() } });
}
