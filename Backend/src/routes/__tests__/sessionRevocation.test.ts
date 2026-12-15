/**
 * Session revocation on password change / reset (services/account/sessionRevocation.ts): a token signed
 * before the change is refused, the token the change hands back works, a failed change revokes nothing,
 * optional auth treats a revoked token as anonymous, and a broken lookup fails closed (503; see
 * authSessionHardening.test.ts for the rest of the audit F1 cases). Runs for real against
 * the test DB through the real auth router and middleware.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import authRouter from '../auth';
import { hashResetToken } from '../auth/shared';
import { authenticate, optionalAuthenticate } from '../../middleware/auth';
import { errorHandler } from '../../middleware/errorHandler';
import { clearRevocationCache } from '../../services/account/sessionRevocation';

const OLD_PASSWORD = 'OldPassw0rd!';
let server: Server;
let baseUrl: string;
let requestNumber = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/auth', authRouter);
  app.get('/probe', authenticate, (req, res) => res.json({ userId: req.user!.id }));
  app.get('/maybe', optionalAuthenticate, (req, res) => res.json({ userId: req.user?.id ?? null }));
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => clearRevocationCache());
afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

async function userWithPassword() {
  return createUser({ password: await bcrypt.hash(OLD_PASSWORD, 4) });
}

// A token issued a minute ago — the situation of a session that existed before the change.
function oldToken(user: { id: string; role: string; email: string }) {
  return jwt.sign({ userId: user.id, role: user.role, email: user.email, iat: Math.floor(Date.now() / 1000) - 60 }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
}

function call(path: string, token: string | null, method = 'GET', body?: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': `198.18.9.${++requestNumber % 250}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('session revocation', () => {
  it('a password change refuses older tokens and hands this device a working one', async () => {
    const user = await userWithPassword();
    const before = oldToken(user);
    expect((await call('/probe', before)).status).toBe(200); // also primes the revocation cache

    const res = await call('/auth/me/password', before, 'PUT', { currentPassword: OLD_PASSWORD, newPassword: 'NewPassw0rd!42' });
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    expect(typeof token).toBe('string');

    const refused = await call('/probe', before);
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { message: string }).message).toMatch(/password was changed/);
    expect((await call('/probe', token)).status).toBe(200);

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.sessionsRevokedAt).not.toBeNull();
    expect(await bcrypt.compare('NewPassw0rd!42', stored.password)).toBe(true);
  });

  it('a token signed in the same second as the change is refused too (session version, not just iat)', async () => {
    const user = await userWithPassword();
    // Signed like signToken signs a fresh login (no revocation yet -> sv 0), with an iat of "now".
    const sameSecond = jwt.sign({ userId: user.id, role: user.role, email: user.email, sv: 0 }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    expect((await call('/probe', sameSecond)).status).toBe(200);

    const res = await call('/auth/me/password', sameSecond, 'PUT', { currentPassword: OLD_PASSWORD, newPassword: 'NewPassw0rd!42' });
    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    // Same iat second as the revocation, but signed under the old session version.
    expect((await call('/probe', sameSecond)).status).toBe(401);
    expect((await call('/probe', token)).status).toBe(200);
    expect((jwt.decode(token) as { sv: number }).sv).toBe(
      (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).sessionsRevokedAt!.getTime()
    );

    // A second change ends the session the first one handed out.
    const again = await call('/auth/me/password', token, 'PUT', { currentPassword: 'NewPassw0rd!42', newPassword: 'Third1Passw0rd!' });
    expect(again.status).toBe(200);
    clearRevocationCache();
    expect((await call('/probe', token)).status).toBe(401);
  });

  it('a legacy token without a session version still follows the iat rule', async () => {
    const user = await userWithPassword();
    await prisma.user.update({ where: { id: user.id }, data: { sessionsRevokedAt: new Date(Date.now() - 120_000) } });
    const legacyNewer = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    const legacyOlder = jwt.sign({ userId: user.id, role: user.role, email: user.email, iat: Math.floor(Date.now() / 1000) - 600 }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    expect((await call('/probe', legacyNewer)).status).toBe(200);
    expect((await call('/probe', legacyOlder)).status).toBe(401);
  });

  it('a wrong current password changes and revokes nothing', async () => {
    const user = await userWithPassword();
    const before = oldToken(user);
    const res = await call('/auth/me/password', before, 'PUT', { currentPassword: 'not-it-123', newPassword: 'NewPassw0rd!42' });
    expect(res.status).toBe(400);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).sessionsRevokedAt).toBeNull();
    expect((await call('/probe', before)).status).toBe(200);
  });

  it('the forgot-password reset also ends existing sessions', async () => {
    const user = await userWithPassword();
    const before = oldToken(user);
    const raw = randomBytes(32).toString('hex');
    await prisma.user.update({ where: { id: user.id }, data: { passwordResetToken: hashResetToken(raw), passwordResetTokenExpires: new Date(Date.now() + 3_600_000) } });

    const res = await call('/auth/reset-password', null, 'POST', { token: raw, password: 'Reset1Passw0rd!' });
    expect(res.status).toBe(200);
    expect((await call('/probe', before)).status).toBe(401);
  });

  it('optional auth treats a revoked token as anonymous', async () => {
    const user = await userWithPassword();
    const before = oldToken(user);
    expect(((await (await call('/maybe', before)).json()) as { userId: string | null }).userId).toBe(user.id);
    await prisma.user.update({ where: { id: user.id }, data: { sessionsRevokedAt: new Date() } });
    clearRevocationCache();
    expect(((await (await call('/maybe', before)).json()) as { userId: string | null }).userId).toBeNull();
  });

  it('a failing revocation lookup refuses the request with 503 (fails closed) and logs it', async () => {
    const user = await userWithPassword();
    const spy = jest.spyOn(prisma.user, 'findUnique').mockRejectedValueOnce(new Error('database unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect((await call('/probe', oldToken(user))).status).toBe(503);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('session revocation check failed'), expect.any(Error));
    } finally {
      spy.mockRestore();
      log.mockRestore();
    }
  });
});
