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
import { QR_FREE_CODES, QR_PLAN_DAILY_LIMIT, activeQrPlan } from '../../services/payments/qrCodeAccess';

// ============================================================
// LEGO QR generator billing: 5 free codes per account, then the monthly (29 GEL) or annual (249 GEL) plan with 50 codes per
// rolling day. createBogOrder is mocked: no real BOG order is ever placed.
// ============================================================

jest.mock('../../services/payments/bogPaymentService', () => ({
  ...jest.requireActual('../../services/payments/bogPaymentService'),
  createBogOrder: jest.fn(),
}));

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

const spendFree = async (user: User) => { for (let i = 0; i < QR_FREE_CODES; i += 1) expect((await call('consume', user)).status).toBe(200); };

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

describe('free codes', () => {
  it('gives every account 5 free codes, then asks for a plan', async () => {
    const user = await createUser();
    expect((await call('status', user, 'GET')).body.freeCodes).toMatchObject({ limit: 5, used: 0, remaining: 5 });
    expect((await call('status', user, 'GET')).body).toMatchObject({
      uploads: { tier: 'free', maxMb: { image: 10, document: 10 }, quotaBytes: 20 * 1024 * 1024, usedBytes: 0 },
      traffic: { limitBytes: 2 * 1024 ** 3, usedBytes: 0 },
    });
    await spendFree(user);
    expect((await call('status', user, 'GET')).body.freeCodes).toMatchObject({ used: 5, remaining: 0 });
    const sixth = await call('consume', user);
    expect(sixth.status).toBe(402);
    expect(sixth.body).toMatchObject({ code: 'PAYMENT_REQUIRED' });
    expect(sixth.body.plans).toEqual([{ key: 'monthly', priceTetri: 2900, days: 30 }, { key: 'annual', priceTetri: 24900, days: 365 }]);
  });

  it('parallel requests cannot take more than the 5 free codes, and one account never uses another\'s', async () => {
    const user = await createUser();
    const results = await Promise.all(Array.from({ length: 12 }, () => call('consume', user)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(QR_FREE_CODES);
    expect(results.filter((r) => r.status === 402)).toHaveLength(12 - QR_FREE_CODES);
    expect((await call('consume', await createUser())).status).toBe(200);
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
    await spendFree(user);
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
    await spendFree(user);
    await buy(user, 'monthly', 'rejected');
    expect((await call('consume', user)).status).toBe(402);
    const paymentId = await buy(user, 'annual');
    await prisma.bogPayment.update({ where: { id: paymentId }, data: { status: 'REFUNDED' } });
    expect((await call('consume', user)).status).toBe(402);
  });

  it('allows 50 codes per rolling day and no more, even in parallel', async () => {
    const user = await createUser();
    await spendFree(user);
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
