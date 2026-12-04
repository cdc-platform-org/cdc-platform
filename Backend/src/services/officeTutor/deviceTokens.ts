/**
 * Extension sign-in tokens. The CDC website page /office-tutor/connect (logged-in user) asks for one;
 * the extension stores it and sends it as `Authorization: Bearer ot_...`.
 * Least privilege: the token is opaque (not a JWT), only its SHA-256 is stored, and only the
 * /api/office-tutor routes accept it (middleware below) — a stolen extension token cannot reach
 * the rest of the account. Revoking = set revokedAt.
 */
import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';

export const DEVICE_TOKEN_PREFIX = 'ot_';
/** Active tokens kept per user; older ones are revoked when a new one is issued. */
const MAX_ACTIVE_PER_USER = 5;
/** A token older than this stops working; the learner signs in again from the side panel. */
const TOKEN_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

const hash = (raw: string) => crypto.createHash('sha256').update(raw).digest('hex');

export async function issueDeviceToken(userId: string): Promise<string> {
  const raw = `${DEVICE_TOKEN_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
  await prisma.officeTutorDeviceToken.create({ data: { userId, tokenHash: hash(raw) } });
  const active = await prisma.officeTutorDeviceToken.findMany({
    where: { userId, revokedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  const stale = active.slice(MAX_ACTIVE_PER_USER).map((t) => t.id);
  if (stale.length) await prisma.officeTutorDeviceToken.updateMany({ where: { id: { in: stale } }, data: { revokedAt: new Date() } });
  return raw;
}

export async function revokeAllDeviceTokens(userId: string): Promise<number> {
  const r = await prisma.officeTutorDeviceToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  return r.count;
}

/** userId for a valid, unrevoked token of a user who is not banned or leaving; null otherwise. */
export async function verifyDeviceToken(raw: string): Promise<{ userId: string; role: string; email: string } | null> {
  if (!raw.startsWith(DEVICE_TOKEN_PREFIX) || raw.length > 100) return null;
  const row = await prisma.officeTutorDeviceToken.findUnique({
    where: { tokenHash: hash(raw) },
    select: { id: true, revokedAt: true, lastUsedAt: true, createdAt: true, user: { select: { id: true, role: true, email: true, isBanned: true, deletionRequestedAt: true } } },
  });
  if (!row || row.revokedAt || !row.user || row.user.isBanned || row.user.deletionRequestedAt) return null;
  if (Date.now() - row.createdAt.getTime() > TOKEN_MAX_AGE_MS) return null;
  // Touch at most once an hour: no write on every question.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 3_600_000) {
    await prisma.officeTutorDeviceToken.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  }
  return { userId: row.user.id, role: String(row.user.role), email: row.user.email };
}

/** Office Tutor auth: an `ot_` device token, or the normal CDC session (website callers, tests). */
export async function officeTutorAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? '';
  const raw = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (raw.startsWith(DEVICE_TOKEN_PREFIX)) {
    const who = await verifyDeviceToken(raw);
    if (!who) return res.status(401).json({ message: 'Invalid or expired token.', code: 'device_token' });
    req.user = { id: who.userId, role: who.role as NonNullable<Request['user']>['role'], email: who.email };
    return next();
  }
  return authenticate(req, res, next);
}
