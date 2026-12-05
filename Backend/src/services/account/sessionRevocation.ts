/**
 * Session revocation — makes every login token issued before a given moment invalid.
 *
 * Login tokens are stateless JWTs that live 7 days (routes/auth/shared.ts signToken), so without this a
 * token obtained with a leaked password keeps working for up to a week after the password is changed.
 * The password change (routes/auth/accountSettings.ts) and the reset flow (routes/auth/credentials.ts)
 * write `User.sessionsRevokedAt` in the same update that stores the new hash; middleware/auth.ts asks
 * sessionStatus() on every authenticated request. A token whose account no longer exists is an ended session
 * too (security audit F1) — and a lookup that ERRORS is never treated as "not revoked": it propagates, and the
 * middleware answers 503 (fail closed).
 *
 * Every token carries the revocation it was signed under as the `sv` (session version) claim: the
 * revocation timestamp in milliseconds, 0 when there was none. A token is accepted only while its `sv`
 * still equals the user's current one, so ANY later password change/reset invalidates it — including a
 * token signed in the same second as the change, which a plain `iat` comparison (seconds) would let
 * through. Tokens signed before this claim existed have no `sv` and fall back to the `iat` rule.
 *
 * Cost: one indexed primary-key lookup per user per CACHE_TTL_MS (in-process cache). With several API
 * instances a revocation reaches the other instances within that TTL — acceptable for this purpose.
 */
import { prisma } from '../../lib/prisma';

const CACHE_TTL_MS = 30_000;
const MAX_CACHED_USERS = 10_000;
interface Revocation {
  /** False when no such account exists (deleted, or a token for an id that never existed). */
  exists: boolean;
  revokedAtMs: number | null;
}
const cache = new Map<string, Revocation & { expires: number }>();

/** Fields to merge into the SAME prisma.user.update that changes the password (no window in between). */
export function revocationUpdate(at: Date = new Date()): { sessionsRevokedAt: Date } {
  return { sessionsRevokedAt: at };
}

/** Call after the update above commits, so this process stops trusting the old tokens at once. */
export function forgetCachedRevocation(userId: string): void {
  cache.delete(userId);
}

/** Revoke every existing session of a user (e.g. a future "sign out everywhere" button). */
export async function revokeSessions(userId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: revocationUpdate() });
  forgetCachedRevocation(userId);
}

async function readRevocation(userId: string): Promise<Revocation> {
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { sessionsRevokedAt: true } });
  return { exists: row !== null, revokedAtMs: row?.sessionsRevokedAt ? row.sessionsRevokedAt.getTime() : null };
}

async function cachedRevocation(userId: string): Promise<Revocation> {
  const now = Date.now();
  const hit = cache.get(userId);
  if (hit && hit.expires > now) return hit;
  const revocation = await readRevocation(userId);
  if (cache.size >= MAX_CACHED_USERS) cache.clear();
  cache.set(userId, { ...revocation, expires: now + CACHE_TTL_MS });
  return revocation;
}

/**
 * The `sv` claim for a token being signed now (routes/auth/shared.ts signToken). Read straight from the
 * database, never the cache, so a token signed right after a password change carries the new version.
 */
export async function currentSessionVersion(userId: string): Promise<number> {
  return (await readRevocation(userId)).revokedAtMs ?? 0;
}

export type SessionStatus = 'valid' | 'revoked' | 'account_missing';

/**
 * Whether the token may still be used. 'account_missing' when no such account exists. With an `sv` claim:
 * 'revoked' whenever it differs from the user's current session version. Without one (a token signed before
 * `sv` existed): 'revoked' when its `iat` (seconds) predates the last revocation — those tokens are at most
 * 7 days old, so this fallback dies out on its own. Throws if the database cannot be read; callers must NOT
 * treat that as "valid".
 */
export async function sessionStatus(userId: string, issuedAtSec: number | undefined, sessionVersion?: number): Promise<SessionStatus> {
  const { exists, revokedAtMs } = await cachedRevocation(userId);
  if (!exists) return 'account_missing';
  if (revokedAtMs === null) return 'valid';
  if (typeof sessionVersion === 'number') return sessionVersion !== revokedAtMs ? 'revoked' : 'valid';
  if (typeof issuedAtSec !== 'number') return 'revoked'; // a token without iat cannot prove it is newer
  return issuedAtSec < Math.floor(revokedAtMs / 1000) ? 'revoked' : 'valid';
}

/** Test helper: forget every cached answer. */
export function clearRevocationCache(): void {
  cache.clear();
}
