// AI-tool credits over HTTP: the public price list, the caller's status, and the BOG top-up checkout
// (pack prices from the server, only for holders of the paid pass, one credit grant per payment).
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { AI_TOOL_PAYMENT_NOTE } from '../../config/aiToolSubscriptions';
import paymentsRouter from '../payments';
import aiCreditsRouter from '../aiCredits';
import { errorHandler } from '../../middleware/errorHandler';
import { createBogOrder } from '../../services/payments/bogPaymentService';
import { completeAiCreditTopup, failAiCreditTopup } from '../../services/aiCredits/topupService';

jest.mock('../../services/payments/bogPaymentService', () => ({ ...jest.requireActual('../../services/payments/bogPaymentService'), createBogOrder: jest.fn() }));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base: string;
let n = 0;

beforeAll(async () => {
  const app = express(); app.set('trust proxy', true); app.use(express.json());
  app.use('/api/payments', paymentsRouter); app.use('/api/ai-credits', aiCreditsRouter); app.use(errorHandler);
  server = await new Promise<Server>(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => { jest.mocked(createBogOrder).mockReset(); jest.mocked(createBogOrder).mockImplementation(async () => ({ bogOrderId: `order-${randomUUID()}`, redirectUrl: 'https://payments.example.test/bog' })); });
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await prisma.$disconnect();
});

async function call(path: string, user?: User, method = 'GET', body?: unknown) {
  const token = user && jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.12.${++n % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
async function withPass(): Promise<User> {
  const user = await createUser();
  await prisma.accessGrant.create({ data: { userId: user.id, resourceType: 'DIGITAL_TOOL', resourceId: 'educator-hub', startsAt: new Date(Date.now() - 1000), expiresAt: new Date(Date.now() + 30 * 86_400_000), note: `${AI_TOOL_PAYMENT_NOTE}t-${user.id}`, createdById: user.id } });
  return user;
}

test('the price list is public and the status needs a login', async () => {
  const costs = await (await call('/api/ai-credits/costs')).json() as { data: { monthlyCredits: number; costs: Record<string, number>; packs: { id: string; priceTetri: number; credits: number }[] } };
  expect(costs.data.monthlyCredits).toBe(80);
  expect(costs.data.costs['educator.essay-grade']).toBe(6);
  expect(costs.data.packs.map(p => [p.priceTetri, p.credits])).toEqual([[500, 75], [1000, 150], [1500, 225]]);
  expect((await call('/api/ai-credits/status')).status).toBe(401);
});

test('status says whether the caller is metered and how much is left today', async () => {
  const plain = await createUser();
  expect((await (await call('/api/ai-credits/status', plain)).json() as any).data).toMatchObject({ metered: false, monthlyLimit: 0, monthlyLeft: 0, topupBalance: 0, periodEndsAt: null });
  const holder = await withPass();
  const status = (await (await call('/api/ai-credits/status', holder)).json() as any).data;
  expect(status).toMatchObject({ metered: true, monthlyLimit: 80, monthlyLeft: 80, renewsAtPeriodEnd: false });
  expect(status.periodEndsInSeconds).toBeGreaterThan(29 * 86_400);
  expect(status.periodEndsInSeconds).toBeLessThanOrEqual(30 * 86_400);
});

test('a top-up needs the paid pass, takes its price from the server and credits the wallet once', async () => {
  const noPass = await createUser();
  const refused = await call('/api/payments/checkout/ai-credits/credits-10', noPass, 'POST', {});
  expect(refused.status).toBe(403);
  expect(createBogOrder).not.toHaveBeenCalled();

  const user = await withPass();
  expect((await call('/api/payments/checkout/ai-credits/credits-999', user, 'POST', {})).status).toBe(404);
  const res = await call('/api/payments/checkout/ai-credits/credits-10', user, 'POST', { amount: 1, credits: 99999 }); // a client-sent price or credits is never read
  expect(res.status).toBe(201);
  expect(jest.mocked(createBogOrder).mock.calls[0][0].amount).toBe(1000);
  const payment = await prisma.bogPayment.findFirstOrThrow({ where: { userId: user.id, purpose: 'AI_CREDITS' } });
  expect(payment).toMatchObject({ amount: 1000, status: 'PENDING' });
  const topup = await prisma.aiCreditTopup.findUniqueOrThrow({ where: { id: payment.referenceId } });
  expect(topup).toMatchObject({ credits: 150, amountTetri: 1000, status: 'PENDING' });

  // A double click reuses the open order.
  const again = await call('/api/payments/checkout/ai-credits/credits-10', user, 'POST', {});
  expect(again.status).toBe(200);
  expect(createBogOrder).toHaveBeenCalledTimes(1);

  expect(await completeAiCreditTopup(topup.id)).toBe(true);
  expect(await completeAiCreditTopup(topup.id)).toBe(false);
  expect((await (await call('/api/ai-credits/status', user)).json() as any).data.topupBalance).toBe(150);
});

test('a failed payment gives no credits', async () => {
  const user = await withPass();
  await call('/api/payments/checkout/ai-credits/credits-5', user, 'POST', {});
  const payment = await prisma.bogPayment.findFirstOrThrow({ where: { userId: user.id, purpose: 'AI_CREDITS' } });
  await failAiCreditTopup(payment.referenceId);
  expect(await completeAiCreditTopup(payment.referenceId)).toBe(false);
  expect((await (await call('/api/ai-credits/status', user)).json() as any).data.topupBalance).toBe(0);
});
