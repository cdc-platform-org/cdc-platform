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

// ============================================================
// The 1 GEL LEGO QR code (paid from 2027-04-01): checkout, what a completed
// payment grants, and spending a credit exactly once. createBogOrder is
// mocked: no real BOG order is ever placed. Only the clock is faked.
// ============================================================

jest.mock('../../services/payments/bogPaymentService', () => ({
  ...jest.requireActual('../../services/payments/bogPaymentService'),
  createBogOrder: jest.fn(),
}));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let requestNumber = 0;

const FREE_DAY = new Date('2027-03-31T23:59:00+04:00');
const PAID_DAY = new Date('2027-04-01T00:01:00+04:00');

function setClock(now: Date) {
  jest.useFakeTimers({
    now,
    doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
      'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
  });
}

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
  setClock(PAID_DAY);
});

afterEach(() => { jest.useRealTimers(); });

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

async function call(path: string, user: User, method = 'POST') {
  const token = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  const res = await fetch(`${baseUrl}/api/payments/qr-code/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.11.${++requestNumber % 250}`, Authorization: `Bearer ${token}` },
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

/** Buys one code through the real checkout route and lets the bank result land. */
async function buy(user: User, result: 'completed' | 'rejected' = 'completed') {
  const checkout = await call('checkout', user);
  expect(checkout.status).toBe(201);
  await applyBogPaymentResult(checkout.body.paymentId, result, { test: true });
  return checkout.body.paymentId as string;
}

describe('QR code checkout', () => {
  it('opens a 1 GEL BOG order after April 1, 2027, and a double click reuses it', async () => {
    const user = await createUser();
    const first = await call('checkout', user);
    expect(first.status).toBe(201);
    expect(jest.mocked(createBogOrder).mock.calls[0][0]).toMatchObject({ amount: 100, currency: 'GEL' });
    const row = await prisma.bogPayment.findUniqueOrThrow({ where: { id: first.body.paymentId } });
    expect(row).toMatchObject({ purpose: 'QR_CODE', amount: 100, status: 'PENDING', paymentModel: 'DIRECT' });

    // createdAt is stamped by the database's real clock; move it onto the faked one.
    await prisma.bogPayment.update({ where: { id: row.id }, data: { createdAt: new Date() } });
    const again = await call('checkout', user);
    expect(again.body.paymentId).toBe(first.body.paymentId);
    expect(createBogOrder).toHaveBeenCalledTimes(1);
  });

  it('never charges during the free period or a platform admin', async () => {
    const admin = await createUser({ adminRole: 'MANAGER' });
    expect((await call('checkout', admin)).status).toBe(409);
    setClock(FREE_DAY);
    expect((await call('checkout', await createUser())).status).toBe(409);
    expect(createBogOrder).not.toHaveBeenCalled();
  });

  it('refuses a banned account', async () => {
    expect((await call('checkout', await createUser({ isBanned: true }))).status).toBe(403);
  });
});

describe('a completed QR payment', () => {
  it('gives exactly one credit and nothing else', async () => {
    const user = await createUser();
    const paymentId = await buy(user);
    await applyBogPaymentResult(paymentId, 'completed', { retry: true });

    expect((await call('status', user, 'GET')).body).toMatchObject({ isFreePeriod: false, availableCredits: 1, priceTetri: 100 });
    expect(await prisma.accessGrant.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.courseEnrollment.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.productPurchase.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.learningPass.count({ where: { userId: user.id } })).toBe(0);
    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(fresh.tutorSubscriptionPeriodEnd).toBeNull();
    expect(fresh.educatorVipPaidUntil).toBeNull();
  });

  it('a rejected payment gives no credit', async () => {
    const user = await createUser();
    await buy(user, 'rejected');
    expect((await call('consume', user)).status).toBe(402);
  });
});

describe('QR code consume', () => {
  it.each([1, 2])('%i credit(s) cannot be spent more times by parallel requests', async (credits) => {
    const user = await createUser();
    for (let i = 0; i < credits; i += 1) {
      await buy(user);
    }
    const results = await Promise.all(Array.from({ length: 10 }, () => call('consume', user)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(credits);
    expect(results.filter((r) => r.status === 402)).toHaveLength(10 - credits);
    expect((await call('status', user, 'GET')).body.availableCredits).toBe(0);
  });

  it('never spends another user\'s credit', async () => {
    const buyer = await createUser();
    await buy(buyer);
    expect((await call('consume', await createUser())).status).toBe(402);
    expect((await call('consume', buyer)).body).toMatchObject({ allowed: true, reason: 'PAID_CREDIT', remaining: 0 });
  });

  it('a refunded payment is not a credit', async () => {
    const user = await createUser();
    const paymentId = await buy(user);
    await prisma.bogPayment.update({ where: { id: paymentId }, data: { status: 'REFUNDED' } });
    expect((await call('consume', user)).status).toBe(402);
  });

  it('is free before April 1, 2027 and for platform admins, without touching credits', async () => {
    const user = await createUser();
    await buy(user);
    setClock(FREE_DAY);
    expect((await call('consume', user)).body).toMatchObject({ allowed: true, reason: 'FREE' });
    setClock(PAID_DAY);
    expect((await call('status', user, 'GET')).body.availableCredits).toBe(1);

    for (const admin of [await createUser({ role: 'SuperAdmin' }), await createUser({ adminRole: 'MODERATOR' })]) {
      expect((await call('consume', admin)).body).toMatchObject({ allowed: true, reason: 'FREE' });
    }
  });
});
