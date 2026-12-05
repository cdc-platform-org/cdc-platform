/**
 * Consent and unsubscribe for update e-mails: the registration checkbox, the dashboard toggle, the signed
 * unsubscribe link (RFC 8058 one-click POST, scanner-safe GET, re-subscribe, forged/expired/foreign tokens) and
 * the guarantee that transactional mail is untouched by the flag.
 * Runs against the real test Postgres (see test/setupEnv.ts).
 */
import 'express-async-errors';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { createHmac, randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { EMAIL_UPDATES_SECRET, JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import credentialRoutes from '../auth/credentials';
import updateEmailRoutes from '../updateEmails';
import notificationRoutes from '../notifications';
import { errorHandler } from '../../middleware/errorHandler';
import { signConfirmToken, signUnsubscribeToken, verifyConfirmToken, verifyUnsubscribeToken } from '../../services/updateNotifications/unsubscribeToken';
import { sendUpdateEmail } from '../../services/updateNotifications/sender';

jest.mock('../../services/updateNotifications/sender', () => ({ sendUpdateEmail: jest.fn().mockResolvedValue(undefined), canSendUpdateEmails: jest.fn(() => true) }));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let requestNumber = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/auth', credentialRoutes);
  // Same order as server.ts: the public update-mail router first, the login-only notifications router after it.
  app.use('/api/notifications', updateEmailRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  await prisma.$disconnect();
});

function bearer(user: User) {
  return jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
}
function call(pathname: string, init: { method?: string; user?: User; body?: unknown; headers?: Record<string, string>; redirect?: 'manual' | 'follow' | 'error' } = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    method: init.method ?? 'GET',
    redirect: init.redirect,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': `198.18.9.${++requestNumber % 250}`,
      ...(init.user ? { Authorization: `Bearer ${bearer(init.user)}` } : {}),
      ...init.headers,
    },
    ...(init.body !== undefined ? { body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body) } : {}),
  });
}
// Response bodies are checked field by field below; a loose type keeps the assertions readable.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response): Promise<any> => response.json();
const dbUser = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });

describe('registration consent checkbox', () => {
  const base = () => ({ name: 'Consent Tester', email: `reg-${randomUUID()}@cdc.test`, password: 'S3cure-pass!', phone: '599123456', acceptedTerms: true });

  test('a ticked box does NOT switch updates on: it sends one confirmation mail (double opt-in) in the chosen language', async () => {
    jest.mocked(sendUpdateEmail).mockClear();
    const payload = { ...base(), emailUpdatesOptIn: true, locale: 'de' };
    const response = await call('/api/auth/register', { method: 'POST', body: payload });
    expect(response.status).toBe(201);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: payload.email } });
    expect(user.emailUpdatesOptIn).toBe(false);
    expect(user.emailUpdatesOptInAt).toBeNull();
    expect(user.preferredLocale).toBe('de');
    expect((await json(response)).user.emailUpdatesOptIn).toBe(false);
    // The mail is sent in the background: wait for it.
    for (let i = 0; i < 50 && jest.mocked(sendUpdateEmail).mock.calls.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(sendUpdateEmail).toHaveBeenCalledTimes(1);
    const mail = jest.mocked(sendUpdateEmail).mock.calls[0][0];
    expect(mail.to).toBe(payload.email);
    expect(mail.subject).toContain('Abonnement');
    // The registrant's own text (name) is not put into a mail to an unconfirmed address.
    expect(mail.html).not.toContain('Consent Tester');
    const link = /confirm-updates\?token=([^"&]+)/.exec(mail.html)?.[1];
    expect(link).toBeTruthy();
    expect(verifyConfirmToken(decodeURIComponent(link!))).toMatchObject({ ok: true, userId: user.id });
    expect((await dbUser(user.id)).emailUpdatesConfirmSentAt).toBeInstanceOf(Date);
  });

  test('stores false when the box is unticked, false-by-default, or the field is absent', async () => {
    for (const extra of [{ emailUpdatesOptIn: false }, {}]) {
      const payload = { ...base(), ...extra };
      const response = await call('/api/auth/register', { method: 'POST', body: payload });
      expect(response.status).toBe(201);
      const user = await prisma.user.findUniqueOrThrow({ where: { email: payload.email } });
      expect(user.emailUpdatesOptIn).toBe(false);
      expect(user.emailUpdatesOptInAt).toBeNull();
    }
  });

  test('rejects a non-boolean consent value and an unknown language', async () => {
    expect((await call('/api/auth/register', { method: 'POST', body: { ...base(), emailUpdatesOptIn: 'yes' } })).status).toBe(400);
    expect((await call('/api/auth/register', { method: 'POST', body: { ...base(), locale: 'xx' } })).status).toBe(400);
  });
});

describe('dashboard toggle (PATCH /api/notifications/email-preferences)', () => {
  test('switching ON only sends a confirmation mail (throttled); the link turns it on; OFF works at once', async () => {
    jest.mocked(sendUpdateEmail).mockClear();
    const user = await createUser();
    const on = await call('/api/notifications/email-preferences', { method: 'PATCH', user, body: { emailUpdatesOptIn: true, locale: 'fr' } });
    expect(on.status).toBe(200);
    const onBody = await json(on);
    expect(onBody.confirmation).toBe('sent');
    expect(onBody.data.subscribed).toBe(false);
    let row = await dbUser(user.id);
    expect(row.emailUpdatesOptIn).toBe(false);
    expect(row.preferredLocale).toBe('fr');
    expect(sendUpdateEmail).toHaveBeenCalledTimes(1);
    expect(jest.mocked(sendUpdateEmail).mock.calls[0][0].to).toBe(user.email);

    // A second click within 10 minutes sends nothing.
    const again = await call('/api/notifications/email-preferences', { method: 'PATCH', user, body: { emailUpdatesOptIn: true } });
    expect((await json(again)).confirmation).toBe('throttled');
    expect(sendUpdateEmail).toHaveBeenCalledTimes(1);

    // GET on the link (a mail scanner) changes nothing; the page's POST switches updates on.
    const token = signConfirmToken(user.id);
    const peek = await call(`/api/notifications/confirm-updates?token=${encodeURIComponent(token)}`);
    expect(peek.status).toBe(200);
    expect((await json(peek)).data).toMatchObject({ subscribed: false });
    expect((await dbUser(user.id)).emailUpdatesOptIn).toBe(false);
    expect((await call(`/api/notifications/confirm-updates?token=${encodeURIComponent(token)}`, { method: 'POST' })).status).toBe(200);
    row = await dbUser(user.id);
    expect(row.emailUpdatesOptIn).toBe(true);
    expect(row.emailUpdatesOptInAt).toBeInstanceOf(Date);

    const state = await call('/api/notifications/email-preferences', { user });
    expect((await json(state)).data.subscribed).toBe(true);

    const off = await call('/api/notifications/email-preferences', { method: 'PATCH', user, body: { emailUpdatesOptIn: false } });
    expect(off.status).toBe(200);
    row = await dbUser(user.id);
    expect(row.emailUpdatesOptIn).toBe(false);
    expect(row.emailUpdatesUnsubscribedAt).toBeInstanceOf(Date);
  });

  test('cannot change another user: a userId in the body or the URL is ignored, only the token owner changes', async () => {
    const me = await createUser();
    const victim = await createUser({ emailUpdatesOptIn: true, emailUpdatesOptInAt: new Date() });
    const response = await call(`/api/notifications/email-preferences?userId=${victim.id}`, {
      method: 'PATCH', user: me, body: { emailUpdatesOptIn: false, userId: victim.id, id: victim.id },
    });
    expect(response.status).toBe(200);
    expect((await dbUser(victim.id)).emailUpdatesOptIn).toBe(true);
    expect((await dbUser(me.id)).emailUpdatesOptIn).toBe(false);
  });

  test('needs a login and a valid body', async () => {
    expect((await call('/api/notifications/email-preferences', { method: 'PATCH', body: { emailUpdatesOptIn: true } })).status).toBe(401);
    expect((await call('/api/notifications/email-preferences')).status).toBe(401);
    const user = await createUser();
    expect((await call('/api/notifications/email-preferences', { method: 'PATCH', user, body: { emailUpdatesOptIn: 'on' } })).status).toBe(400);
    expect((await call('/api/notifications/email-preferences', { method: 'PATCH', user, body: { emailUpdatesOptIn: true, locale: 'xx' } })).status).toBe(400);
  });

  test('the old login-only notifications routes still require a login (mount order did not open them)', async () => {
    expect((await call('/api/notifications')).status).toBe(401);
  });
});

describe('signed unsubscribe link and RFC 8058 one-click', () => {
  async function subscribed() {
    return createUser({ emailUpdatesOptIn: true, emailUpdatesOptInAt: new Date() });
  }
  const link = (token: string) => `/api/notifications/unsubscribe?token=${encodeURIComponent(token)}`;

  test('a valid link works without login: the one-click POST (form body ignored) switches updates off at once', async () => {
    const user = await subscribed();
    const response = await call(link(signUnsubscribeToken(user.id)), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    });
    expect(response.status).toBe(200);
    const row = await dbUser(user.id);
    expect(row.emailUpdatesOptIn).toBe(false);
    expect(row.emailUpdatesUnsubscribedAt).toBeInstanceOf(Date);
  });

  test('a GET (what a link scanner does) never unsubscribes, as JSON or as a browser redirect', async () => {
    const user = await subscribed();
    const token = signUnsubscribeToken(user.id);
    const jsonResponse = await call(link(token));
    expect(jsonResponse.status).toBe(200);
    const body = await json(jsonResponse);
    expect(body.data.subscribed).toBe(true);
    expect(body.data.email).not.toContain(user.email); // masked
    const browser = await call(link(token), { headers: { Accept: 'text/html,application/xhtml+xml' }, redirect: 'manual' });
    expect(browser.status).toBe(302);
    expect(browser.headers.get('location')).toContain('/unsubscribe?token=');
    const row = await dbUser(user.id);
    expect(row.emailUpdatesOptIn).toBe(true);
    expect(row.emailUpdatesUnsubscribedAt).toBeNull();
  });

  test('re-subscribe with the same token turns updates back on', async () => {
    const user = await subscribed();
    const token = signUnsubscribeToken(user.id);
    await call(link(token), { method: 'POST' });
    expect((await dbUser(user.id)).emailUpdatesOptIn).toBe(false);
    const response = await call(`/api/notifications/resubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' });
    expect(response.status).toBe(200);
    const row = await dbUser(user.id);
    expect(row.emailUpdatesOptIn).toBe(true);
    expect(row.emailUpdatesUnsubscribedAt).toBeNull();
  });

  test('the link only undoes a fresh unsubscribe: later, or without one, it never turns updates back on', async () => {
    const user = await subscribed();
    const token = signUnsubscribeToken(user.id);
    const resubscribe = () => call(`/api/notifications/resubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' });
    // Off without an unsubscribe through the link: an old mail cannot be used to re-confirm consent.
    await prisma.user.update({ where: { id: user.id }, data: { emailUpdatesOptIn: false, emailUpdatesUnsubscribedAt: null } });
    expect((await resubscribe()).status).toBe(403);
    expect((await dbUser(user.id)).emailUpdatesOptIn).toBe(false);
    // Unsubscribed an hour ago: someone holding a forwarded mail cannot opt the user back in.
    await prisma.user.update({ where: { id: user.id }, data: { emailUpdatesUnsubscribedAt: new Date(Date.now() - 60 * 60 * 1000) } });
    const late = await resubscribe();
    expect(late.status).toBe(403);
    expect(((await late.json()) as { code: string }).code).toBe('RESUBSCRIBE_EXPIRED');
    expect((await dbUser(user.id)).emailUpdatesOptIn).toBe(false);
  });

  test('a missing or garbled token is 400; a forged, foreign, expired or wrong-purpose token is 403 and changes nothing', async () => {
    const user = await subscribed();
    const other = await subscribed();
    const good = signUnsubscribeToken(user.id);
    const [body] = good.split('.');
    const otherBody = signUnsubscribeToken(other.id).split('.')[0];
    const key = createHmac('sha256', EMAIL_UPDATES_SECRET).update('cdc-email-updates-unsubscribe-v1').digest();
    const wrongPurposeBody = Buffer.from(JSON.stringify({ u: user.id, p: 'password_reset', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
    const wrongPurpose = `${wrongPurposeBody}.${createHmac('sha256', key).update(wrongPurposeBody).digest('base64url')}`;

    const malformed = ['', 'not-a-token', 'a.b.c', `${body}`, '%%%.%%%'];
    for (const token of malformed) {
      expect((await call(link(token), { method: 'POST' })).status).toBe(400);
    }
    expect((await call('/api/notifications/unsubscribe', { method: 'POST' })).status).toBe(400);

    const forged = [
      `${body}.${Buffer.from('forged-signature-forged-signature!').toString('base64url')}`, // right user, made-up signature
      `${otherBody}.${good.split('.')[1]}`, // another user's payload under this user's signature
      signUnsubscribeToken(user.id, Date.now() - 401 * 24 * 60 * 60 * 1000), // signed correctly but expired
      wrongPurpose, // signed correctly but for another purpose
    ];
    for (const token of forged) {
      expect((await call(link(token), { method: 'POST' })).status).toBe(403);
      expect((await call(link(token))).status).toBe(403);
      expect((await call(`/api/notifications/resubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' })).status).toBe(403);
    }
    expect((await dbUser(user.id)).emailUpdatesOptIn).toBe(true);
    expect((await dbUser(other.id)).emailUpdatesOptIn).toBe(true);
  });

  test('confirmation link: an unsubscribe token cannot confirm, and a link older than the last unsubscribe is refused', async () => {
    const user = await createUser();
    const confirm = (token: string) => call(`/api/notifications/confirm-updates?token=${encodeURIComponent(token)}`, { method: 'POST' });
    expect((await confirm(signUnsubscribeToken(user.id))).status).toBe(403);
    // ...nor can a confirmation token unsubscribe.
    expect((await call(`/api/notifications/unsubscribe?token=${encodeURIComponent(signConfirmToken(user.id))}`, { method: 'POST' })).status).toBe(403);
    const oldLink = signConfirmToken(user.id, Date.now() - 60 * 60 * 1000);
    await prisma.user.update({ where: { id: user.id }, data: { emailUpdatesUnsubscribedAt: new Date(Date.now() - 5 * 60 * 1000) } });
    const refused = await confirm(oldLink);
    expect(refused.status).toBe(403);
    expect((await json(refused)).code).toBe('TOKEN_SUPERSEDED');
    expect((await dbUser(user.id)).emailUpdatesOptIn).toBe(false);
    // Expired after 7 days.
    expect((await confirm(signConfirmToken(user.id, Date.now() - 8 * 24 * 60 * 60 * 1000))).status).toBe(403);
    // A fresh link works.
    expect((await confirm(signConfirmToken(user.id))).status).toBe(200);
    expect((await dbUser(user.id)).emailUpdatesOptIn).toBe(true);
  });

  test('a token is valid for about 400 days and binds only the user id', () => {
    const userId = randomUUID();
    const issued = Date.now();
    const token = signUnsubscribeToken(userId, issued);
    expect(verifyUnsubscribeToken(token, issued + 399 * 24 * 60 * 60 * 1000)).toEqual({ ok: true, userId });
    expect(verifyUnsubscribeToken(token, issued + 401 * 24 * 60 * 60 * 1000)).toEqual({ ok: false, reason: 'expired' });
    const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString());
    expect(Object.keys(payload).sort()).toEqual(['exp', 'p', 'u']);
  });
});

describe('transactional e-mail is independent of the update flag', () => {
  test('verification and password-reset mail are still sent to a user who unsubscribed', async () => {
    jest.mocked(sendUpdateEmail).mockClear();
    const user = await createUser({ emailUpdatesOptIn: true });
    await call(`/api/notifications/unsubscribe?token=${encodeURIComponent(signUnsubscribeToken(user.id))}`, { method: 'POST' });
    expect((await dbUser(user.id)).emailUpdatesOptIn).toBe(false);

    // emailService reads RESEND_API_KEY when it loads, so load a fresh copy with a fake provider.
    const send = jest.fn().mockResolvedValue({ data: { id: 'mail_1' }, error: null });
    const previousKey = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = 're_test_key_not_real';
    let mail!: typeof import('../../services/integrations/emailService');
    jest.isolateModules(() => {
      jest.doMock('resend', () => ({ Resend: class { emails = { send }; } }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      mail = require('../../services/integrations/emailService');
    });
    process.env.RESEND_API_KEY = previousKey;

    await mail.sendVerificationEmail(user.email, 'verify-token');
    await mail.sendPasswordResetEmail(user.email, 'reset-token');
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.every(([message]) => message.to === user.email)).toBe(true);
    expect(sendUpdateEmail).not.toHaveBeenCalled();
  });

  test('the transactional sender never reads the opt-in flag (guard against a future mix-up)', () => {
    const source = fs.readFileSync(path.join(__dirname, '../../services/integrations/emailService.ts'), 'utf8');
    expect(source).not.toMatch(/emailUpdatesOptIn|updateNotifications/);
  });
});
