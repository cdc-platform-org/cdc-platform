import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import paymentsRouter from '../payments';
import { applyBogPaymentResult } from '../payments/bogCallback';
import { errorHandler } from '../../middleware/errorHandler';
import { createBogOrder } from '../../services/payments/bogPaymentService';
import { QR_PLAN_DAILY_LIMIT, activeQrPlan } from '../../services/payments/qrCodeAccess';
import { isQrPromoActive } from '../../services/payments/qrPromo';

// ============================================================
// LEGO QR generator billing (owner decision 2026-12-20): link codes are free for good (50 per rolling day); every other code needs
// the monthly (29 GEL) or annual (249 GEL) plan with 50 codes per rolling day; until 31 March 2027 every code is free (promo).
// The 5 free document codes of the earlier rule are gone. createBogOrder is mocked: no real BOG order is ever placed.
// The promo switch is mocked too, so the rules after the promo are tested today; the real date boundary has its own test.
// ============================================================

jest.mock('../../services/payments/bogPaymentService', () => ({
  ...jest.requireActual('../../services/payments/bogPaymentService'),
  createBogOrder: jest.fn(),
}));

jest.mock('../../services/payments/qrPromo', () => ({
  ...jest.requireActual('../../services/payments/qrPromo'),
  isQrPromoActive: jest.fn(),
}));
const realPromo = jest.requireActual<typeof import('../../services/payments/qrPromo')>('../../services/payments/qrPromo');

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let requestNumber = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/payments', paymentsRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(isQrPromoActive).mockReturnValue(false);
  jest.mocked(createBogOrder).mockImplementation(async () => ({ bogOrderId: `order-${randomUUID()}`, redirectUrl: 'https://payments.example.test/bog' }));
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

async function call(path: string, user: User, method = 'POST', body?: object) {
  const token = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  const res = await fetch(`${baseUrl}/api/payments/qr-code/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.11.${++requestNumber % 250}`, Authorization: `Bearer ${token}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

/** Buys a plan through the real checkout route and lets the bank result land. */
async function buy(user: User, plan: 'monthly' | 'annual', result: 'completed' | 'rejected' = 'completed') {
  const checkout = await call('checkout', user, 'POST', { plan });
  expect(checkout.status).toBe(201);
  await applyBogPaymentResult(checkout.body.paymentId, result, { test: true });
  return checkout.body.paymentId as string;
}

describe('QR plan checkout', () => {
  it.each([['monthly', 2900, 'qr-plan-monthly'], ['annual', 24900, 'qr-plan-annual']] as const)('opens a %s BOG order at the server price, and a double click reuses it', async (plan, amount, referenceId) => {
    const user = await createUser();
    const first = await call('checkout', user, 'POST', { plan, amount: 1 });
    expect(first.status).toBe(201);
    expect(jest.mocked(createBogOrder).mock.calls[0][0]).toMatchObject({ amount, currency: 'GEL' });
    const row = await prisma.bogPayment.findUniqueOrThrow({ where: { id: first.body.paymentId } });
    expect(row).toMatchObject({ purpose: 'QR_CODE', amount, referenceId, status: 'PENDING', paymentModel: 'DIRECT' });

    const again = await call('checkout', user, 'POST', { plan });
    expect(again.body.paymentId).toBe(first.body.paymentId);
    expect(createBogOrder).toHaveBeenCalledTimes(1);
  });

  it('refuses an unknown plan, a platform admin and a banned account', async () => {
    expect((await call('checkout', await createUser(), 'POST', { plan: 'weekly' })).status).toBe(400);
    expect((await call('checkout', await createUser({ adminRole: 'MANAGER' }), 'POST', { plan: 'monthly' })).status).toBe(409);
    expect((await call('checkout', await createUser({ isBanned: true }), 'POST', { plan: 'monthly' })).status).toBe(403);
    expect(createBogOrder).not.toHaveBeenCalled();
  });
});

describe('no plan, after the promo', () => {
  it('a non-link code asks for a plan at once (no free codes left over), and the status lists no upload kind', async () => {
    const user = await createUser();
    const status = (await call('status', user, 'GET')).body;
    expect(status.freeCodes).toBeUndefined();
    expect(status).toMatchObject({
      uploads: { tier: 'free', maxMb: {}, quotaBytes: 20 * 1024 * 1024, usedBytes: 0, pdfImages: { maxImages: 0, maxTotalMb: 0 } },
      traffic: { limitBytes: 2 * 1024 ** 3, usedBytes: 0 },
    });
    expect(status.uploads.maxMb).toEqual({});
    const first = await call('consume', user);
    expect(first.status).toBe(402);
    expect(first.body).toMatchObject({ code: 'PAYMENT_REQUIRED', message: expect.stringContaining('Link QR codes stay free') });
    expect(first.body.plans).toEqual([{ key: 'monthly', priceTetri: 2900, days: 30 }, { key: 'annual', priceTetri: 24900, days: 365 }]);
    expect(await prisma.qrCodeIssue.count({ where: { userId: user.id } })).toBe(0);
  });

  it('parallel non-link requests all get 402 and record nothing; another account\'s link code still works', async () => {
    const user = await createUser();
    const results = await Promise.all(Array.from({ length: 12 }, () => call('consume', user, 'POST', { kind: 'image' })));
    expect(results.every((r) => r.status === 402)).toBe(true);
    expect(await prisma.qrCodeIssue.count({ where: { userId: user.id } })).toBe(0);
    expect((await call('consume', await createUser(), 'POST', { kind: 'link' })).body).toMatchObject({ allowed: true, reason: 'BASE' });
  });

  it('rows left by the removed 5 free codes give nothing', async () => {
    const user = await createUser();
    await prisma.qrCodeIssue.createMany({ data: Array.from({ length: 2 }, () => ({ userId: user.id, source: 'FREE' })) });
    expect((await call('consume', user, 'POST', { kind: 'document' })).status).toBe(402);
    expect((await call('status', user, 'GET')).body.daily).toMatchObject({ used: 0 });
  });

  it('platform admins are never limited and use no free codes', async () => {
    const admin = await createUser({ adminRole: 'MODERATOR' });
    for (let i = 0; i < 7; i += 1) expect((await call('consume', admin)).body).toMatchObject({ allowed: true, reason: 'ADMIN' });
    expect(await prisma.qrCodeIssue.count({ where: { userId: admin.id } })).toBe(0);
  });
});

describe('a paid plan', () => {
  it('a completed monthly payment unlocks codes and grants nothing else', async () => {
    const user = await createUser();
    const paymentId = await buy(user, 'monthly');
    await applyBogPaymentResult(paymentId, 'completed', { retry: true });

    expect((await call('consume', user)).body).toMatchObject({ allowed: true, reason: 'PLAN' });
    const status = (await call('status', user, 'GET')).body;
    expect(status.plan).toMatchObject({ active: true, planKey: 'monthly' });
    expect(status.uploads).toMatchObject({ tier: 'plan', maxMb: { image: 10, document: 25, video: 50 }, quotaBytes: 200 * 1024 * 1024 });
    expect(status.traffic).toMatchObject({ limitBytes: 20 * 1024 ** 3 });
    expect(await prisma.accessGrant.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.courseEnrollment.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.learningPass.count({ where: { userId: user.id } })).toBe(0);
  });

  it('a rejected or refunded payment gives no plan', async () => {
    const user = await createUser();
    await buy(user, 'monthly', 'rejected');
    expect((await call('consume', user)).status).toBe(402);
    const paymentId = await buy(user, 'annual');
    await prisma.bogPayment.update({ where: { id: paymentId }, data: { status: 'REFUNDED' } });
    expect((await call('consume', user)).status).toBe(402);
  });

  it('allows 50 codes per rolling day and no more, even in parallel', async () => {
    const user = await createUser();
    await buy(user, 'annual');
    const results = await Promise.all(Array.from({ length: QR_PLAN_DAILY_LIMIT + 5 }, () => call('consume', user)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(QR_PLAN_DAILY_LIMIT);
    expect(results.filter((r) => r.status === 429)).toHaveLength(5);
    // A day later the limit is open again.
    await prisma.qrCodeIssue.updateMany({ where: { userId: user.id, source: 'PLAN' }, data: { createdAt: new Date(Date.now() - 25 * 3600 * 1000) } });
    expect((await call('consume', user)).status).toBe(200);
  });

  it('plans last 30 / 365 days and a renewal starts when the previous plan ends', async () => {
    const user = await createUser();
    await buy(user, 'monthly');
    await buy(user, 'monthly');
    const now = new Date();
    const plan = await activeQrPlan(user.id, now);
    const days = (plan.expiresAt!.getTime() - now.getTime()) / 86_400_000;
    expect(days).toBeGreaterThan(59);
    expect(days).toBeLessThanOrEqual(60);
    expect((await activeQrPlan(user.id, new Date(now.getTime() + 61 * 86_400_000))).active).toBe(false);
    const annual = await createUser();
    await buy(annual, 'annual');
    expect((await activeQrPlan(annual.id, new Date(now.getTime() + 364 * 86_400_000))).planKey).toBe('annual');
  });
});

describe('promo: every code free until 31 March 2027', () => {
  it('runs through 31 March and ends at midnight, Tbilisi time', () => {
    expect(realPromo.isQrPromoActive(new Date('2026-12-19T12:00:00+04:00'))).toBe(true);
    expect(realPromo.isQrPromoActive(new Date('2027-03-31T23:59:59+04:00'))).toBe(true);
    expect(realPromo.isQrPromoActive(new Date('2027-04-01T00:00:00+04:00'))).toBe(false);
    expect(realPromo.qrPromoEndsAt().toISOString()).toBe('2027-03-31T20:00:00.000Z');
  });

  it('gives every code without a plan, keeps the free upload tier, and says so in the status', async () => {
    jest.mocked(isQrPromoActive).mockReturnValue(true);
    const user = await createUser();
    for (let i = 0; i < 7; i += 1) expect((await call('consume', user)).body).toMatchObject({ allowed: true, reason: 'PROMO' });
    const status = (await call('status', user, 'GET')).body;
    expect(status.promo).toEqual({ active: true, endsAt: '2027-03-31T20:00:00.000Z' });
    expect(status.daily).toMatchObject({ used: 7, remaining: QR_PLAN_DAILY_LIMIT - 7 });
    expect(status.uploads).toMatchObject({ tier: 'free', maxMb: { image: 10, document: 10 }, pdfImages: { maxImages: 5, maxTotalMb: 40 } });
    expect(await prisma.qrCodeIssue.count({ where: { userId: user.id, source: 'PROMO' } })).toBe(7);
    expect(createBogOrder).not.toHaveBeenCalled();
  });

  it('keeps the 50-per-day limit during the promo, even in parallel', async () => {
    jest.mocked(isQrPromoActive).mockReturnValue(true);
    const user = await createUser();
    const results = await Promise.all(Array.from({ length: QR_PLAN_DAILY_LIMIT + 5 }, () => call('consume', user)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(QR_PLAN_DAILY_LIMIT);
    expect(results.filter((r) => r.status === 429)).toHaveLength(5);
    // A day later the limit is open again (a rolling 24 h, not a cap for the whole promo).
    await prisma.qrCodeIssue.updateMany({ where: { userId: user.id, source: 'PROMO' }, data: { createdAt: new Date(Date.now() - 25 * 3600 * 1000) } });
    expect((await call('consume', user)).body).toMatchObject({ allowed: true, reason: 'PROMO' });
    expect((await call('status', user, 'GET')).body.daily).toMatchObject({ used: 1, remaining: QR_PLAN_DAILY_LIMIT - 1 });
  });

  it('when the promo ends a photo / document / PDF code needs a plan at once and the uploads lock; link codes stay free', async () => {
    const user = await createUser();
    jest.mocked(isQrPromoActive).mockReturnValue(true);
    for (const kind of ['image', 'pdf', 'document']) expect((await call('consume', user, 'POST', { kind })).body).toMatchObject({ allowed: true, reason: 'PROMO' });
    jest.mocked(isQrPromoActive).mockReturnValue(false);
    const status = (await call('status', user, 'GET')).body;
    expect(status.promo).toMatchObject({ active: false });
    expect(status.uploads).toMatchObject({ tier: 'free', pdfImages: { maxImages: 0 } });
    expect(status.uploads.maxMb).toEqual({});
    for (const kind of ['image', 'pdf', 'document', 'video']) expect((await call('consume', user, 'POST', { kind })).status).toBe(402);
    expect((await call('consume', user, 'POST', { kind: 'link' })).body).toMatchObject({ allowed: true, reason: 'BASE' });
  });

  it('an account with a plan keeps spending plan codes during the promo', async () => {
    const user = await createUser();
    await buy(user, 'monthly');
    jest.mocked(isQrPromoActive).mockReturnValue(true);
    expect((await call('consume', user)).body).toMatchObject({ allowed: true, reason: 'PLAN' });
    expect((await call('status', user, 'GET')).body.daily).toMatchObject({ used: 1 });
  });
});

describe('freemium after the promo: only link codes stay free', () => {
  it('after the cutoff link codes are free past any count (source BASE), within the 50-a-day limit', async () => {
    const user = await createUser();
    for (let i = 0; i < 7; i += 1) expect((await call('consume', user, 'POST', { kind: 'link' })).body).toMatchObject({ allowed: true, reason: 'BASE' });
    expect((await call('status', user, 'GET')).body.daily).toMatchObject({ used: 7, remaining: QR_PLAN_DAILY_LIMIT - 7 });
    expect(await prisma.qrCodeIssue.count({ where: { userId: user.id, source: 'BASE' } })).toBe(7);
    await prisma.qrCodeIssue.createMany({ data: Array.from({ length: QR_PLAN_DAILY_LIMIT - 7 }, () => ({ userId: user.id, source: 'BASE' })) });
    expect((await call('consume', user, 'POST', { kind: 'link' })).status).toBe(429);
  });

  it('after the cutoff a photo, Photos -> PDF, document, video or a page that sends no kind gets 402 and records nothing', async () => {
    const user = await createUser();
    for (const kind of ['image', 'pdf', 'document', 'video']) {
      const res = await call('consume', user, 'POST', { kind });
      expect(res.status).toBe(402);
      expect(res.body).toMatchObject({ allowed: false, code: 'PAYMENT_REQUIRED' });
    }
    expect((await call('consume', user)).status).toBe(402);
    expect(await prisma.qrCodeIssue.count({ where: { userId: user.id } })).toBe(0);
  });

  it('during the promo a document is free too (PROMO), a link is BASE, and both share the 50-a-day limit', async () => {
    jest.mocked(isQrPromoActive).mockReturnValue(true);
    const user = await createUser();
    expect((await call('consume', user, 'POST', { kind: 'document' })).body).toMatchObject({ allowed: true, reason: 'PROMO' });
    expect((await call('consume', user, 'POST', { kind: 'link' })).body).toMatchObject({ allowed: true, reason: 'BASE' });
    await prisma.qrCodeIssue.createMany({ data: Array.from({ length: QR_PLAN_DAILY_LIMIT - 2 }, (_, i) => ({ userId: user.id, source: i % 2 ? 'PROMO' : 'BASE' })) });
    expect((await call('consume', user, 'POST', { kind: 'image' })).status).toBe(429);
    expect((await call('consume', user, 'POST', { kind: 'document' })).status).toBe(429);
  });

  it('a plan account spends plan codes whatever the kind', async () => {
    const user = await createUser();
    await buy(user, 'monthly');
    expect((await call('consume', user, 'POST', { kind: 'link' })).body).toMatchObject({ allowed: true, reason: 'PLAN' });
  });

  it('refuses an unknown kind or extra fields with 400', async () => {
    const user = await createUser();
    expect((await call('consume', user, 'POST', { kind: 'pizza' })).status).toBe(400);
    expect((await call('consume', user, 'POST', { kind: 'link', free: true })).status).toBe(400);
    expect(await prisma.qrCodeIssue.count({ where: { userId: user.id } })).toBe(0);
  });
});

describe('GET /api/payments/qr-code/promo (public)', () => {
  it('answers without sign-in with the switch and the cutoff, which follows LEGO_QR_PROMO_UNTIL', async () => {
    jest.mocked(isQrPromoActive).mockReturnValue(true);
    const res = await fetch(`${baseUrl}/api/payments/qr-code/promo`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ active: true, endsAt: '2027-03-31T20:00:00.000Z' });
    const saved = process.env.LEGO_QR_PROMO_UNTIL;
    process.env.LEGO_QR_PROMO_UNTIL = '2027-05-01T00:00:00+04:00';
    try {
      jest.mocked(isQrPromoActive).mockReturnValue(false);
      expect(await (await fetch(`${baseUrl}/api/payments/qr-code/promo`)).json()).toEqual({ active: false, endsAt: '2027-04-30T20:00:00.000Z' });
    } finally {
      if (saved === undefined) delete process.env.LEGO_QR_PROMO_UNTIL; else process.env.LEGO_QR_PROMO_UNTIL = saved;
    }
  });
});
