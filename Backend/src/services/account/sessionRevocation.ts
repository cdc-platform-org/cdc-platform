/**
 * Session revocation — makes every login token issued before a given moment invalid.
 *
 * Login tokens are stateless JWTs that live 7 days (routes/auth/shared.ts signToken), so without this a
 * token obtained with a leaked password keeps working for up to a week after the password is changed.
 * The password change (routes/auth/accountSettings.ts) and the reset flow (routes/auth/credentials.ts)
 * write `User.sessionsRevokedAt` in the same update that stores the new hash; middleware/auth.ts asks
 * isTokenRevoked() on every authenticated request.
 *
 * Cost: one indexed primary-key lookup per user per CACHE_TTL_MS (in-process cache). With several API
 * instances a revocation reaches the other instances within that TTL — acceptable for this purpose.
 */
import { prisma } from '../../lib/prisma';

const CACHE_TTL_MS = 30_000;
const MAX_CACHED_USERS = 10_000;
const cache = new Map<string, { revokedAtSec: number | null; expires: number }>();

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

async function revokedAtSeconds(userId: string): Promise<number | null> {
  const now = Date.now();
  const hit = cache.get(userId);
  if (hit && hit.expires > now) return hit.revokedAtSec;
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { sessionsRevokedAt: true } });
  const revokedAtSec = row?.sessionsRevokedAt ? Math.floor(row.sessionsRevokedAt.getTime() / 1000) : null;
  if (cache.size >= MAX_CACHED_USERS) cache.clear();
  cache.set(userId, { revokedAtSec, expires: now + CACHE_TTL_MS });
  return revokedAtSec;
}

/**
 * True when a token issued at `issuedAtSec` (the JWT `iat` claim, in seconds) predates the user's last
 * revocation. Second precision on purpose: the fresh token a password change hands back is signed in
 * the same second as the revocation and must stay valid.
 */
export async function isTokenRevoked(userId: string, issuedAtSec: number | undefined): Promise<boolean> {
  const revokedAtSec = await revokedAtSeconds(userId);
  if (revokedAtSec === null) return false;
  if (typeof issuedAtSec !== 'number') return true; // a token without iat cannot prove it is newer
  return issuedAtSec < revokedAtSec;
}

/** Test helper: forget every cached answer. */
export function clearRevocationCache(): void {
  cache.clear();
}
