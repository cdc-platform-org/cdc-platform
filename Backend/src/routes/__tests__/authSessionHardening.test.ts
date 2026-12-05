/**
 * Security audit F1 (2026-12-05): the session middleware must accept a token ONLY if it really is a session
 * token of an existing, non-revoked account.
 *
 * Before the fix, an OAuth `state` token (publicly issued by GET /auth/github and /auth/facebook, signed with
 * the same secret) passed authenticate() because the payload was only type-cast; req.user.id became undefined,
 * the revocation lookup then threw and "failed open", and `where: { userId: undefined }` made Prisma drop the
 * ownership filter, so GET /mentorship/mine listed EVERY user's requests. These tests run the real middleware
 * and the real mentorship router against the test DB and pin: strict claim shape, key/purpose separation,
 * fail-closed revocation (503 / anonymous), missing account = ended session, per-user isolation, and that a
 * legitimate (also pre-`purpose`) session keeps working.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import mentorshipRouter from '../mentorship';
import { signOauthState, signToken, verifyOauthState } from '../auth/shared';
import { authenticate, optionalAuthenticate } from '../../middleware/auth';
import { requireToolVisible, invalidateToolVisibilityCache } from '../../middleware/toolVisibility';
import { errorHandler } from '../../middleware/errorHandler';
import { clearRevocationCache } from '../../services/account/sessionRevocation';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.get('/probe', authenticate, (req, res) => res.json({ userId: req.user!.id }));
  app.get('/maybe', optionalAuthenticate, (req, res) => res.json({ userId: req.user?.id ?? null }));
  app.use('/mentorship', mentorshipRouter);
  app.post('/secret-tool', requireToolVisible('secret-tool'), (_req, res) => res.json({ ok: true }));
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  clearRevocationCache();
  invalidateToolVisibilityCache();
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

function call(path: string, token: string | null, method = 'GET') {
  return fetch(`${baseUrl}${path}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} });
}

/** A session token like the ones signed before the `purpose` claim existed (still valid for up to 7 days). */
function legacySession(user: { id: string; role: string; email: string }, extra: Record<string, unknown> = {}) {
  return jwt.sign({ userId: user.id, role: user.role, email: user.email, ...extra }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
}

describe('F1 — only a real session token opens a session', () => {
  it('refuses an OAuth state token on authenticate() and treats it as anonymous on optionalAuthenticate()', async () => {
    const state = signOauthState('Student');
    expect((await call('/probe', state)).status).toBe(401);
    expect(((await (await call('/maybe', state)).json()) as { userId: string | null }).userId).toBeNull();
  });

  it('GET /mentorship/mine with an OAuth state token is 401 and never queries MentorshipRequest', async () => {
    const owner = await createUser();
    await prisma.mentorshipRequest.create({ data: { userId: owner.id, message: 'private request of the owner' } });
    const findMany = jest.spyOn(prisma.mentorshipRequest, 'findMany');

    const res = await call('/mentorship/mine', signOauthState('Student'));

    expect(res.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
    expect(JSON.stringify(await res.json())).not.toContain('private request');
  });

  it('a user sees only their own mentorship requests', async () => {
    const a = await createUser();
    const b = await createUser();
    await prisma.mentorshipRequest.create({ data: { userId: a.id, message: 'request of A' } });
    await prisma.mentorshipRequest.create({ data: { userId: b.id, message: 'request of B' } });

    const res = await call('/mentorship/mine', await signToken(a));

    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { userId: string; message: string }[] };
    expect(data.map((r) => r.message)).toEqual(['request of A']);
    expect(data.every((r) => r.userId === a.id)).toBe(true);
  });

  it.each([
    ['no userId', (u: { role: string; email: string }) => ({ role: u.role, email: u.email })],
    ['empty userId', (u: { role: string; email: string }) => ({ userId: '', role: u.role, email: u.email })],
    ['numeric userId', (u: { role: string; email: string }) => ({ userId: 12345, role: u.role, email: u.email })],
    ['unknown role', (u: { email: string }, id: string) => ({ userId: id, role: 'Root', email: u.email })],
    ['no email', (u: { role: string }, id: string) => ({ userId: id, role: u.role })],
    ['another purpose', (u: { role: string; email: string }, id: string) => ({ userId: id, role: u.role, email: u.email, purpose: 'oauth-state' })],
    ['exam-session shape', (_u: unknown, id: string) => ({ userId: id, courseId: 'c', examId: 'e', answerKeyEnc: 'x' })],
  ])('refuses a signed token with %s', async (_name, build) => {
    const user = await createUser();
    const payload = (build as (u: never, id: string) => Record<string, unknown>)(user as never, user.id);
    const token = jwt.sign(payload, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    expect((await call('/probe', token)).status).toBe(401);
    expect(((await (await call('/maybe', token)).json()) as { userId: string | null }).userId).toBeNull();
  });

  it('keeps accepting a legitimate session, with or without the newer purpose claim', async () => {
    const user = await createUser();
    const fresh = await signToken(user);
    expect((jwt.decode(fresh) as { purpose?: string }).purpose).toBe('session');
    expect((await call('/probe', fresh)).status).toBe(200);
    expect((await call('/probe', legacySession(user))).status).toBe(200);
  });

  it('keeps the two token kinds apart by key as well as by claim', () => {
    const state = signOauthState('Client');
    expect(() => jwt.verify(state, JWT_SECRET)).toThrow(); // not signed with the session secret
    expect(verifyOauthState(state).role).toBe('Client');
    const session = jwt.sign({ userId: 'u', role: 'Student', email: 'a@b.co', purpose: 'session' }, JWT_SECRET);
    expect(() => verifyOauthState(session)).toThrow(); // and a session can never be replayed as a state
    expect(() => verifyOauthState(jwt.sign({ purpose: 'oauth-state' }, JWT_SECRET))).toThrow();
  });
});

describe('F1 — the revocation check fails closed', () => {
  it('answers 503 and never reaches the handler when the revocation lookup itself fails', async () => {
    const user = await createUser();
    const token = legacySession(user);
    jest.spyOn(prisma.user, 'findUnique').mockRejectedValueOnce(new Error('database unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await call('/probe', token);

    expect(res.status).toBe(503);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('session revocation check failed'), expect.any(Error));
  });

  it('optionalAuthenticate() proceeds anonymously (never as the claimed user) when the lookup fails', async () => {
    const user = await createUser();
    const token = legacySession(user);
    jest.spyOn(prisma.user, 'findUnique').mockRejectedValueOnce(new Error('database unavailable'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await call('/maybe', token);

    expect(res.status).toBe(200);
    expect(((await res.json()) as { userId: string | null }).userId).toBeNull();
  });

  it('a signed token for an account that does not exist (any more) is an ended session', async () => {
    const ghost = { id: randomUUID(), role: 'Student', email: 'ghost@cdc.test' };
    const res = await call('/probe', legacySession(ghost));
    expect(res.status).toBe(401);
    expect(((await res.json()) as { message: string }).message).toMatch(/no longer exists/i);
    expect(((await (await call('/maybe', legacySession(ghost))).json()) as { userId: string | null }).userId).toBeNull();
  });
});

describe('F1 — admin-only tool gate uses the same strict session check', () => {
  async function adminOnlyTool() {
    invalidateToolVisibilityCache();
    jest.spyOn(prisma.siteContent, 'findUnique').mockResolvedValue({ content: { tools: [{ slug: 'secret-tool', status: 'ADMIN_ONLY' }] } } as never);
  }

  it('an OAuth state token, an ordinary user and a missing-claims token are all refused; a real admin passes', async () => {
    const admin = await createUser({ adminRole: 'SUPER_ADMIN', role: 'SuperAdmin' });
    const plain = await createUser();
    await adminOnlyTool();

    expect((await call('/secret-tool', signOauthState('Student'), 'POST')).status).toBe(403);
    expect((await call('/secret-tool', legacySession(plain), 'POST')).status).toBe(403);
    expect((await call('/secret-tool', jwt.sign({ userId: admin.id }, JWT_SECRET, { expiresIn: '1h' }), 'POST')).status).toBe(403);
    expect((await call('/secret-tool', null, 'POST')).status).toBe(403);
    expect((await call('/secret-tool', await signToken(admin), 'POST')).status).toBe(200);
  });
});
