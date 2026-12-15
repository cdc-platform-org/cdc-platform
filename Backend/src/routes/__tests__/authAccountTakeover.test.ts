/**
 * Security audit F2 + F3 (2026-12-05), through the real auth router against the test DB (the three providers'
 * network calls are stubbed, nothing leaves the machine).
 *
 * F2 — an address on SUPER_ADMIN_EMAILS must NOT make a public sign-up an admin: register, login, Google, GitHub and
 *      Facebook sign-in all leave adminRole empty; accounts that already are admins keep their rights.
 * F3 — password registration no longer pretends the address is verified (it mails a link instead); and when the real
 *      owner later signs in with a provider that verified the address, a stranger's earlier unverified registration
 *      loses its password, reset/verification links, payout IBAN, login sessions and Office Tutor device tokens,
 *      while a genuinely verified account links untouched; and a password check that straddles a revocation never
 *      yields a token for the new session version.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { createUser } from '../../test/factories';
import authRouter from '../auth';
import { googleClient, signOauthState } from '../auth/shared';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { errorHandler } from '../../middleware/errorHandler';
import { clearRevocationCache } from '../../services/account/sessionRevocation';
import { sendVerificationEmail } from '../../services/integrations/emailService';
import { issueDeviceToken, verifyDeviceToken } from '../../services/officeTutor/deviceTokens';

// The listed addresses are unique per run, so the suite can be re-run against the same database.
jest.mock('../../utils/env', () => {
  const run = (process.env.AUTH_TEST_RUN = process.env.AUTH_TEST_RUN || String(Date.now()));
  return {
    ...jest.requireActual('../../utils/env'),
    SUPER_ADMIN_EMAILS: ['register', 'login', 'google', 'github', 'facebook'].map((k) => `listed-${k}-${run}@cdc.test`),
    GOOGLE_CLIENT_ID: 'test-google-client',
    GITHUB_CLIENT_ID: 'test-github-client',
    GITHUB_CLIENT_SECRET: 'test-github-secret',
    GITHUB_CALLBACK_URL: 'http://localhost/auth/github/callback',
    FACEBOOK_CLIENT_ID: 'test-facebook-client',
    FACEBOOK_CLIENT_SECRET: 'test-facebook-secret',
    FACEBOOK_CALLBACK_URL: 'http://localhost/auth/facebook/callback',
  };
});
jest.mock('../../services/integrations/emailService', () => ({
  ...jest.requireActual('../../services/integrations/emailService'),
  sendVerificationEmail: jest.fn(async () => undefined),
}));

const RUN = process.env.AUTH_TEST_RUN as string;
const listed = (kind: string) => `listed-${kind}-${RUN}@cdc.test`;
const STRANGER_PASSWORD = 'Stranger-chose-this-1';
const realFetch = globalThis.fetch.bind(globalThis);
const PROVIDERS = ['google', 'github', 'facebook'] as const;
type Provider = (typeof PROVIDERS)[number];

let server: Server;
let baseUrl: string;
let requestNumber = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/auth', authRouter);
  app.get('/probe', authenticate, (req, res) => res.json({ userId: req.user!.id }));
  app.get('/admin-only', authenticate, requireAdminRole('SUPER_ADMIN'), (_req, res) => res.json({ ok: true }));
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  clearRevocationCache();
  (sendVerificationEmail as jest.Mock).mockClear();
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

function call(path: string, opts: { token?: string | null; method?: string; body?: unknown; manualRedirect?: boolean; cookie?: string } = {}) {
  const { token, method = 'GET', body, manualRedirect, cookie } = opts;
  requestNumber += 1;
  return realFetch(`${baseUrl}${path}`, {
    method,
    redirect: manualRedirect ? 'manual' : 'follow',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': `198.19.${Math.floor(requestNumber / 250) % 250}.${requestNumber % 250}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function register(email: string, password = STRANGER_PASSWORD) {
  const res = await call('/auth/register', { method: 'POST', body: { name: 'Some Person', email, password, acceptedTerms: true } });
  expect(res.status).toBe(201);
  return (await res.json()) as { token: string; user: { adminRole: string | null; role: string; emailVerifiedAt: string | null } };
}

/** Signs in through the provider (stubbed) as the holder of `email` and returns the CDC session token. */
async function socialSignIn(provider: Provider, email: string, providerUserId: string): Promise<string> {
  if (provider === 'google') {
    jest.spyOn(googleClient, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({ email, email_verified: true, sub: providerUserId, name: 'Real Owner' }),
    } as never);
    const res = await call('/auth/google', { method: 'POST', body: { idToken: 'stubbed' } });
    expect(res.status).toBe(200);
    return ((await res.json()) as { token: string }).token;
  }
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    if (url.startsWith(baseUrl)) return realFetch(input as never, init);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/login/oauth/access_token') || url.includes('/oauth/access_token')) return json({ access_token: 'stub-access-token' });
    if (url.startsWith('https://api.github.com/user')) return json({ id: Number(providerUserId), login: 'real-owner', name: 'Real Owner', email, avatar_url: null });
    if (url.startsWith('https://graph.facebook.com/me')) return json({ id: providerUserId, name: 'Real Owner', email });
    throw new Error(`unexpected outbound request in test: ${url}`);
  });
  const { location } = await finishRedirectFlow(provider);
  expect(location).toContain('/auth/oauth-callback?code=');
  expect(location).not.toContain('token=');
  const exchanged = await call('/auth/oauth/exchange', { method: 'POST', body: { code: new URL(location).searchParams.get('code'), verifier: VERIFIER } });
  expect(exchanged.status).toBe(200);
  return ((await exchanged.json()) as { token: string }).token;
}

const VERIFIER = 'v'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('hex');

/** Runs the provider callback as the browser that started the flow (nonce cookie + matching state). */
async function finishRedirectFlow(provider: Provider, opts: { cookie?: string | null; nonce?: string } = {}) {
  const nonce = opts.nonce ?? `nonce-${RUN}-${++providerIdCounter}`;
  const state = encodeURIComponent(signOauthState('Student', undefined, nonce, CHALLENGE));
  const cookie = opts.cookie === undefined ? `cdc_oauth_nonce=${nonce}` : opts.cookie ?? undefined;
  const res = await call(`/auth/${provider}/callback?code=stub&state=${state}`, { manualRedirect: true, cookie });
  expect(res.status).toBe(302);
  return { location: res.headers.get('location') ?? '', headers: res.headers };
}

// A fresh provider-side id per sign-in (googleId/githubId/facebookId are unique columns). GitHub ids are numbers,
// so the numeric ones start with a non-zero digit.
let providerIdCounter = 0;
const nextProviderId = (provider: Provider) => (provider === 'google' ? `g-sub-${RUN}-${++providerIdCounter}` : `7${RUN.slice(-6)}${++providerIdCounter}`);

describe('F2 — an address on SUPER_ADMIN_EMAILS grants no admin rights', () => {
  it('register: a listed, not-yet-registered address becomes an ordinary Student', async () => {
    const { token, user } = await register(listed('register'));

    expect(user.adminRole).toBeNull();
    expect(user.role).toBe('Student');
    expect(jwt.decode(token)).toMatchObject({ role: 'Student' });
    const stored = await prisma.user.findUniqueOrThrow({ where: { email: listed('register') } });
    expect(stored.adminRole).toBeNull();
    expect(stored.role).toBe('Student');
    expect((await call('/admin-only', { token })).status).toBe(403);
  });

  it('login: an existing account at a listed address is not promoted either', async () => {
    await createUser({ email: listed('login'), password: await bcrypt.hash(STRANGER_PASSWORD, 4) });

    const res = await call('/auth/login', { method: 'POST', body: { email: listed('login'), password: STRANGER_PASSWORD } });

    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    expect((await prisma.user.findUniqueOrThrow({ where: { email: listed('login') } })).adminRole).toBeNull();
    expect((await call('/admin-only', { token })).status).toBe(403);
  });

  it.each(PROVIDERS)('%s sign-in: a brand-new account at a listed address is an ordinary Student', async (provider) => {
    const token = await socialSignIn(provider, listed(provider), nextProviderId(provider));

    const stored = await prisma.user.findUniqueOrThrow({ where: { email: listed(provider) } });
    expect(stored.adminRole).toBeNull();
    expect(stored.role).toBe('Student');
    expect((await call('/admin-only', { token })).status).toBe(403);
  });

  it('an account that already is an admin keeps its rights when it signs in', async () => {
    const admin = await createUser({ adminRole: 'SUPER_ADMIN', role: 'SuperAdmin', password: await bcrypt.hash(STRANGER_PASSWORD, 4) });

    const res = await call('/auth/login', { method: 'POST', body: { email: admin.email, password: STRANGER_PASSWORD } });

    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).adminRole).toBe('SUPER_ADMIN');
    expect((await call('/admin-only', { token })).status).toBe(200);
  });
});

describe('F3 — an address is verified only by proving it', () => {
  it('register leaves the address unverified and mails the verification link, which then verifies it', async () => {
    const email = `fresh-${RUN}@cdc.test`;
    const { token } = await register(email);

    const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(stored.emailVerifiedAt).toBeNull();
    expect(stored.emailVerificationToken).toEqual(expect.any(String));
    expect(stored.emailVerificationTokenExpires!.getTime()).toBeGreaterThan(Date.now());
    expect(sendVerificationEmail).toHaveBeenCalledWith(email, stored.emailVerificationToken);

    const res = await call('/auth/verify-email', { method: 'POST', token, body: { token: stored.emailVerificationToken } });
    expect(res.status).toBe(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(after.emailVerifiedAt).not.toBeNull();
    expect(after.emailVerificationToken).toBeNull();
  });

  it('variant A: a bare link (no session, or someone else\'s session) does not verify and keeps the link usable', async () => {
    const email = `variant-a-${RUN}@cdc.test`;
    const owner = await register(email);
    const other = await register(`variant-a-other-${RUN}@cdc.test`);
    const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
    const body = { token: stored.emailVerificationToken };

    for (const token of [null, other.token]) {
      const res = await call('/auth/verify-email', { method: 'POST', token, body });
      expect(res.status).toBe(token ? 403 : 401); // 403 keeps the web client from signing a foreign session out
      expect(((await res.json()) as { code: string }).code).toBe('LOGIN_REQUIRED');
    }
    const untouched = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(untouched.emailVerifiedAt).toBeNull();
    expect(untouched.emailVerificationToken).toBe(stored.emailVerificationToken);

    // Signed in as the account itself (knows the password): verified, and a second click is a harmless 400.
    expect((await call('/auth/verify-email', { method: 'POST', token: owner.token, body })).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerifiedAt).not.toBeNull();
    expect((await call('/auth/verify-email', { method: 'POST', token: owner.token, body })).status).toBe(400);
  });

  it.each(PROVIDERS)(
    '%s: the real owner signing in ends the password, links and sessions a stranger set up by registering first',
    async (provider) => {
      const email = `victim-${provider}-${RUN}@cdc.test`;
      const stranger = await register(email); // the stranger holds the password AND a live session
      await call('/auth/forgot-password', { method: 'POST', body: { email } }); // and an outstanding reset link
      expect((await call('/auth/login', { method: 'POST', body: { email, password: STRANGER_PASSWORD } })).status).toBe(200);
      expect((await call('/probe', { token: stranger.token })).status).toBe(200);
      expect((await prisma.user.findUniqueOrThrow({ where: { email } })).passwordResetToken).not.toBeNull();
      const strangerRow = await prisma.user.findUniqueOrThrow({ where: { email } });
      await prisma.user.update({ where: { id: strangerRow.id }, data: { payoutIban: 'GE00STRANGERIBAN', payoutIbanUpdatedAt: new Date() } });
      const strangerDeviceToken = await issueDeviceToken(strangerRow.id);
      expect(await verifyDeviceToken(strangerDeviceToken)).not.toBeNull();

      const providerId = nextProviderId(provider);
      const ownerToken = await socialSignIn(provider, email, providerId);
      // No clearRevocationCache() here on purpose: the stranger's /probe above cached "valid", so this only passes
      // because the link itself drops that cached answer (a revocation must bite at once, not after the 30 s TTL).

      expect((await call('/auth/login', { method: 'POST', body: { email, password: STRANGER_PASSWORD } })).status).toBe(401);
      expect((await call('/probe', { token: stranger.token })).status).toBe(401);
      expect((await call('/probe', { token: ownerToken })).status).toBe(200);
      const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(stored.emailVerifiedAt).not.toBeNull(); // the provider vouched for the address
      expect(stored[`${provider}Id` as 'googleId' | 'githubId' | 'facebookId']).toBe(providerId);
      expect(stored.sessionsRevokedAt).not.toBeNull();
      expect(stored.passwordResetToken).toBeNull();
      expect(stored.emailVerificationToken).toBeNull();
      expect(stored.payoutIban).toBeNull(); // money must not go to an IBAN the stranger typed in
      expect(stored.payoutIbanUpdatedAt).toBeNull();
      expect(await verifyDeviceToken(strangerDeviceToken)).toBeNull(); // the 180-day extension token ends too
    }
  );

  it.each(PROVIDERS)('%s: linking an account whose address WAS verified leaves its password and sessions alone', async (provider) => {
    const user = await createUser({
      email: `verified-${provider}-${RUN}@cdc.test`,
      password: await bcrypt.hash(STRANGER_PASSWORD, 4),
      emailVerifiedAt: new Date(),
    });
    const login = await call('/auth/login', { method: 'POST', body: { email: user.email, password: STRANGER_PASSWORD } });
    const { token: existingSession } = (await login.json()) as { token: string };
    await prisma.user.update({ where: { id: user.id }, data: { payoutIban: 'GE00OWNERSOWNIBAN' } });
    const deviceToken = await issueDeviceToken(user.id);

    const providerId = nextProviderId(provider);
    await socialSignIn(provider, user.email, providerId);

    expect((await call('/auth/login', { method: 'POST', body: { email: user.email, password: STRANGER_PASSWORD } })).status).toBe(200);
    expect((await call('/probe', { token: existingSession })).status).toBe(200);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.sessionsRevokedAt).toBeNull();
    expect(stored[`${provider}Id` as 'googleId' | 'githubId' | 'facebookId']).toBe(providerId);
    expect(stored.payoutIban).toBe('GE00OWNERSOWNIBAN');
    expect(await verifyDeviceToken(deviceToken)).not.toBeNull();
  });

  it('a doubled Google sign-in (One Tap firing twice) leaves BOTH returned tokens valid', async () => {
    const email = `doubletap-${RUN}@cdc.test`;
    const stranger = await register(email);
    const providerId = nextProviderId('google');
    jest.spyOn(googleClient, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({ email, email_verified: true, sub: providerId, name: 'Real Owner' }),
    } as never);

    const [first, second] = await Promise.all([
      call('/auth/google', { method: 'POST', body: { idToken: 'stubbed' } }),
      call('/auth/google', { method: 'POST', body: { idToken: 'stubbed' } }),
    ]);

    expect([first.status, second.status]).toEqual([200, 200]);
    const tokens = [(await first.json()) as { token: string }, (await second.json()) as { token: string }].map((r) => r.token);
    for (const token of tokens) expect((await call('/probe', { token })).status).toBe(200);
    expect((await call('/probe', { token: stranger.token })).status).toBe(401); // still wiped exactly once
  });

  it('a password check that straddles a revocation does not receive a token for the NEW session version', async () => {
    const email = `race-${RUN}@cdc.test`;
    await register(email);
    const stranger = await prisma.user.findUniqueOrThrow({ where: { email } });
    const realCompare = bcrypt.compare as (...args: unknown[]) => Promise<boolean>;
    // The wipe (or a reset) commits while bcrypt is still comparing, i.e. AFTER the login read its row.
    jest.spyOn(bcrypt, 'compare').mockImplementation((async (...args: unknown[]) => {
      const ok = await realCompare(...args);
      await prisma.user.update({ where: { id: stranger.id }, data: { sessionsRevokedAt: new Date() } });
      return ok;
    }) as never);

    const res = await call('/auth/login', { method: 'POST', body: { email, password: STRANGER_PASSWORD } });

    expect(res.status).toBe(200); // the password was right when the row was read
    const { token } = (await res.json()) as { token: string };
    clearRevocationCache();
    expect((await call('/probe', { token })).status).toBe(401); // but the token it got is already revoked
  });
});

describe('F9 — redirect sign-in hands the page a one-time code, not a session', () => {
  const REDIRECT_PROVIDERS = ['github', 'facebook'] as const;

  async function stubProvider(provider: Provider, email: string) {
    const id = nextProviderId(provider);
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
      if (url.startsWith(baseUrl)) return realFetch(input as never, init);
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/oauth/access_token')) return json({ access_token: 'stub-access-token' });
      if (url.startsWith('https://api.github.com/user')) return json({ id: Number(id), login: 'f9-user', name: 'F9 User', email, avatar_url: null });
      if (url.startsWith('https://graph.facebook.com/me')) return json({ id, name: 'F9 User', email });
      throw new Error(`unexpected outbound request in test: ${url}`);
    });
  }

  it.each(REDIRECT_PROVIDERS)('%s: the code works once and only once, and never leaks a session token into the URL', async (provider) => {
    await stubProvider(provider, `f9-once-${provider}-${RUN}@cdc.test`);
    const { location, headers } = await finishRedirectFlow(provider);
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('referrer-policy')).toBe('no-referrer');
    const code = new URL(location).searchParams.get('code');
    expect(code).toEqual(expect.any(String));

    const first = await call('/auth/oauth/exchange', { method: 'POST', body: { code, verifier: VERIFIER } });
    expect(first.status).toBe(200);
    const { token } = (await first.json()) as { token: string };
    expect((await call('/probe', { token })).status).toBe(200);
    expect((await call('/auth/oauth/exchange', { method: 'POST', body: { code, verifier: VERIFIER } })).status).toBe(400);
  });

  it.each(REDIRECT_PROVIDERS)('%s: a code redeemed without the secret of the browser that started it (login CSRF) is refused and stays usable by the real browser', async (provider) => {
    await stubProvider(provider, `f9-pkce-${provider}-${RUN}@cdc.test`);
    const { location } = await finishRedirectFlow(provider);
    const code = new URL(location).searchParams.get('code');
    for (const verifier of [undefined, '', 'w'.repeat(43)]) {
      expect((await call('/auth/oauth/exchange', { method: 'POST', body: { code, verifier } })).status).toBe(400);
    }
    expect((await call('/auth/oauth/exchange', { method: 'POST', body: { code, verifier: VERIFIER } })).status).toBe(200);
  });

  it('rejects garbage, a session token and a state token used as a code', async () => {
    const { token } = await register(`f9-garbage-${RUN}@cdc.test`);
    for (const code of ['', 'not-a-jwt', token, signOauthState('Student', undefined, 'x', CHALLENGE)]) {
      expect((await call('/auth/oauth/exchange', { method: 'POST', body: { code, verifier: VERIFIER } })).status).toBe(400);
    }
  });

  it.each(REDIRECT_PROVIDERS)('%s: a callback from a browser that did not start the flow (no or wrong cookie) is refused', async (provider) => {
    const email = `f9-csrf-${provider}-${RUN}@cdc.test`;
    await stubProvider(provider, email);
    for (const cookie of [null, 'cdc_oauth_nonce=someone-elses-nonce']) {
      const { location } = await finishRedirectFlow(provider, { cookie, nonce: `nonce-${RUN}-csrf-${provider}` });
      expect(location).toContain(`/auth/login?error=${provider}`);
    }
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull(); // no account was created or signed in
  });

  it('starting the flow sets the httpOnly nonce cookie and a state that carries only its hash', async () => {
    expect((await call('/auth/github', { manualRedirect: true })).status).toBe(400); // no browser challenge, no flow
    const res = await call(`/auth/github?cc=${CHALLENGE}`, { manualRedirect: true });
    expect(res.status).toBe(302);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^cdc_oauth_nonce=[0-9a-f]{48};/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const nonce = /cdc_oauth_nonce=([0-9a-f]+)/.exec(cookie)![1];
    const state = new URL(res.headers.get('location') ?? '').searchParams.get('state') as string;
    expect(state).not.toContain(nonce);
  });
});
