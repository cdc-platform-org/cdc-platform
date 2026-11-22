/**
 * Auth for /api/admin/studio-pipeline: either the owner's CLI token or a
 * normal admin session (SUPER_ADMIN / MANAGER).
 * Exports: isValidStudioCliToken, studioAdminOrCliAuth.
 *
 * The CLI sends `Authorization: Bearer <STUDIO_CLI_TOKEN>`. It is accepted
 * only when the env var is set and at least 32 characters long, and it is
 * compared in constant time. Anything else falls through to the usual JWT
 * check (middleware/auth.ts), so a wrong CLI token is just a 401.
 */
import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { authenticate, requireAdminRole } from './auth';

export const MIN_CLI_TOKEN_LENGTH = 32;

export function isValidStudioCliToken(presented: string | undefined, configured: string | undefined = process.env.STUDIO_CLI_TOKEN): boolean {
  const expected = (configured ?? '').trim();
  if (!presented || expected.length < MIN_CLI_TOKEN_LENGTH) return false;
  // Hash both sides so the comparison is constant-time even when the
  // lengths differ (timingSafeEqual needs equal-length buffers).
  const a = crypto.createHash('sha256').update(presented).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

const adminOnly = requireAdminRole('SUPER_ADMIN', 'MANAGER');

export function studioAdminOrCliAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const bearer = header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : undefined;
  if (isValidStudioCliToken(bearer)) {
    // The token belongs to the platform owner: same visibility as SUPER_ADMIN
    // (costs included). No user id — jobs record source CLI instead.
    req.adminRole = 'SUPER_ADMIN';
    res.locals.studioCli = true;
    return next();
  }
  return authenticate(req, res, (err?: unknown) => {
    if (err) return next(err);
    return adminOnly(req, res, next);
  });
}
