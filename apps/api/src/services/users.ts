import { initials, levelFor, type MeUser, type PublicUser, type ThemePref } from '@gauntlet/shared';
import { eq, inArray } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import { HttpError, notFound } from '../context.js';
import { decrypt, encrypt } from '../crypto.js';
import { users } from '../db/schema.js';
import type { SparkyUser } from '@gauntlet/sparky';
import { savedDisplay } from './display.js';

export type UserRow = typeof users.$inferSelect;

/** "Maya Rodriguez" -> "Maya R." for leaderboards. */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? name;
  return `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.`;
}

export function toPublicUser(
  u: Pick<UserRow, 'id' | 'displayName'> & Partial<Pick<UserRow, 'badgeXp'>>,
): PublicUser {
  const card: PublicUser = {
    id: u.id,
    displayName: u.displayName,
    initials: initials(u.displayName),
  };
  if (u.badgeXp != null) card.level = levelFor(u.badgeXp).level;
  return card;
}

/** What the demo account gets instead of anything that needs a real SparkyFitness. */
export function demoBlocked(): HttpError {
  return new HttpError(
    403,
    'This is the demo account, so that is switched off. Sign up to use it with your own data.',
    'demo_account',
  );
}

export function isAdmin(ctx: Pick<AppContext, 'cfg'>, u: Pick<UserRow, 'email'>): boolean {
  return ctx.cfg.adminEmails.has(u.email.toLowerCase());
}

export function toMe(
  u: UserRow,
  ctx: Pick<AppContext, 'cfg'>,
  theme: ThemePref | null = null,
): MeUser {
  return {
    ...toPublicUser(u),
    email: u.email,
    timezone: u.timezone,
    settings: {
      shareWorkoutDetails: u.shareWorkoutDetails,
      shareEvents: u.shareEvents,
      healthConnectSync: u.healthConnectSync,
      shareProfileStats: u.shareProfileStats,
      units: savedDisplay(u).units ?? null,
      clock: savedDisplay(u).clock ?? null,
      locale: savedDisplay(u).locale ?? null,
      theme,
    },
    sparkyKeyStatus: u.keyStatus,
    visibility: u.visibility,
    handle: u.handle,
    isAdmin: isAdmin(ctx, u),
    demo: u.isDemo,
    deletionScheduledAt: u.deletionScheduledAt?.toISOString() ?? null,
  };
}

export async function getUser(ctx: AppContext, id: string): Promise<UserRow> {
  const [u] = await ctx.db.select().from(users).where(eq(users.id, id));
  if (!u) throw notFound('User not found');
  return u;
}

export async function getUsers(ctx: AppContext, ids: string[]): Promise<Map<string, UserRow>> {
  if (!ids.length) return new Map();
  const rows = await ctx.db
    .select()
    .from(users)
    .where(inArray(users.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r]));
}

/** The user's SparkyFitness API key, decrypted. */
export function sparkyToken(ctx: AppContext, u: UserRow): string {
  if (u.isDemo) throw demoBlocked();
  if (!u.sparkyKeyEnc || u.keyStatus !== 'active') {
    throw new HttpError(
      409,
      'Your SparkyFitness connection expired. Sign in again.',
      'sparky_key_invalid',
    );
  }
  return decrypt(u.sparkyKeyEnc, ctx.cfg.encryptionKey);
}

export async function markKeyInvalid(ctx: AppContext, userId: string) {
  await ctx.db.update(users).set({ keyStatus: 'invalid' }).where(eq(users.id, userId));
}

function defaultName(s: SparkyUser): string {
  if (s.name?.trim()) return s.name.trim().slice(0, 40);
  const local = s.email.split('@')[0] ?? 'Athlete';
  return local.charAt(0).toUpperCase() + local.slice(1, 40);
}

/** Create or update the Gauntlet user for a SparkyFitness account, storing its new API key. */
export async function upsertFromSparky(
  ctx: AppContext,
  s: SparkyUser,
  apiKey: string,
  keyId: string | null,
  timezone?: string,
): Promise<{ user: UserRow; previousKeyId: string | null }> {
  const [existing] = await ctx.db.select().from(users).where(eq(users.sparkyUserId, s.id));
  const sparkyKeyEnc = encrypt(apiKey, ctx.cfg.encryptionKey);
  if (existing) {
    const [user] = await ctx.db
      .update(users)
      .set({
        email: s.email || existing.email,
        sparkyKeyEnc,
        sparkyKeyId: keyId,
        keyStatus: 'active',
      })
      .where(eq(users.id, existing.id))
      .returning();
    return { user: user!, previousKeyId: existing.sparkyKeyId };
  }
  const [user] = await ctx.db
    .insert(users)
    .values({
      sparkyUserId: s.id,
      email: s.email,
      displayName: defaultName(s),
      timezone: timezone && isValidTimeZone(timezone) ? timezone : 'UTC',
      sparkyKeyEnc,
      sparkyKeyId: keyId,
    })
    .returning();
  return { user: user!, previousKeyId: null };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
