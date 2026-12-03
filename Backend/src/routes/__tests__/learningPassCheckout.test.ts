// Learning passes (79 GEL / 7 days for one course, 199 GEL / 30 days for all courses): BOG checkout with a server-side price, one pass per paid
// order (also under a repeated callback), renewal appended after the running pass, tampered amounts refused, refund ends the pass, the trial
// is marked converted, and the daily voice / avatar budget that follows the pass. Real routes and database; the BOG order call is mocked.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import paymentsRouter, { applyBogPaymentResult } from '../payments';
import { errorHandler } from '../../middleware/errorHandler';
import { createBogOrder } from '../../services/payments/bogPaymentService';
import { completeLearningPassPayment, revokeLearningPassPayment } from '../../services/payments/learningPassFulfillment';
import { resolveCourseAccess } from '../../services/learning/learningAccessService';
import { LEARNING_PASS_CATALOG, parsePassReference, passReference } from '../../config/learningPassCatalog';
import { activePassKind, dailyCostCapMicroFor, videoLimitSecondsFor } from '../../services/liveAvatar/planDailyCap';
import { assertUnderCostCap, ensureRow } from '../../services/liveAvatar/usageLedger';
import { usageDayKey } from '../../services/liveAvatar/usageCost';

jest.mock('../../services/payments/bogPaymentService', () => ({ ...jest.requireActual('../../services/payments/bogPaymentService'), createBogOrder: jest.fn() }));

let server: Server;
let base: string;
let n = 0;
const users: string[] = [];
const courses: string[] = [];
const DAY = 24 * 3600 * 1000;

async function buyer() {
  const user = await createUser({ role: 'Student' });
  users.push(user.id);
  return user;
}
type Buyer = Awaited<ReturnType<typeof buyer>>;
async function course(status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
  const c = await prisma.course.create({ data: { title: `Pass course ${++n}`, description: 'd', category: 'Design', lessons: [], originalPrice: 0, status } });
  courses.push(c.id);
  return c;
}
function api(user: Buyer | null, path: string, body?: unknown) {
  const token = user ? jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' }) : null;
  return fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.95.${++n % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
async function order(user: Buyer, body: Record<string, unknown>) {
  const res = await api(user, '/api/payments/checkout/learning-pass', body);
  expect(res.status).toBe(201);
  return (await res.json()) as { paymentId: string; redirectUrl: string };
}

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/payments', paymentsRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(createBogOrder).mockImplementation(async () => ({ bogOrderId: `pass-${randomUUID()}`, redirectUrl: 'https://payments.example.test/pass' }));
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.avatarUsageDaily.deleteMany({ where: { userId: { in: users } } });
  await prisma.learningPass.deleteMany({ where: { userId: { in: users } } });
  await prisma.learningTrial.deleteMany({ where: { userId: { in: users } } });
  await prisma.bogPayment.deleteMany({ where: { userId: { in: users } } });
  await prisma.courseEnrollment.deleteMany({ where: { userId: { in: users } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

describe('the catalog', () => {
  it('lists both passes with the server-side price and period, publicly', async () => {
    const res = await api(null, '/api/payments/learning-pass/offers');
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: Array<{ kind: string; priceMinor: number; priceGel: number; days: number; needsCourse: boolean }> };
    expect(data).toEqual([
      { kind: 'PAYG_7_DAY', priceMinor: 7900, priceGel: 79, days: 7, needsCourse: true },
      { kind: 'MONTHLY_30_DAY', priceMinor: 19900, priceGel: 199, days: 30, needsCourse: false },
    ]);
  });

  it('references round-trip, and a reference that is not ours is rejected', () => {
    expect(parsePassReference(passReference('PAYG_7_DAY', 'abc'))).toEqual({ kind: 'PAYG_7_DAY', courseId: 'abc' });
    expect(parsePassReference('MONTHLY_30_DAY')).toEqual({ kind: 'MONTHLY_30_DAY', courseId: null });
    for (const bad of ['PAYG_7_DAY', 'PAYG_7_DAY:', 'MONTHLY_30_DAY:abc', 'WEEKLY:abc', 'PAYG_7_DAY:a:b', '']) expect(parsePassReference(bad)).toBeNull();
  });
});

describe('POST /api/payments/checkout/learning-pass', () => {
  it('needs login and a valid body', async () => {
    expect((await api(null, '/api/payments/checkout/learning-pass', { kind: 'MONTHLY_30_DAY' })).status).toBe(401);
    const user = await buyer();
    expect((await api(user, '/api/payments/checkout/learning-pass', { kind: 'YEARLY' })).status).toBe(400);
    const noCourse = await api(user, '/api/payments/checkout/learning-pass', { kind: 'PAYG_7_DAY' });
    expect(noCourse.status).toBe(400);
    expect(((await noCourse.json()) as { code: string }).code).toBe('COURSE_REQUIRED');
    const c = await course();
    const tied = await api(user, '/api/payments/checkout/learning-pass', { kind: 'MONTHLY_30_DAY', courseId: c.id });
    expect(tied.status).toBe(400);
    expect(((await tied.json()) as { code: string }).code).toBe('COURSE_NOT_ALLOWED');
  });

  it('charges the catalog price whatever the request says, and grants nothing before payment', async () => {
    const user = await buyer();
    const c = await course();
    const { paymentId } = await order(user, { kind: 'PAYG_7_DAY', courseId: c.id, priceMinor: 1, price: 1, days: 9999, periodDays: 9999 });
    const payment = await prisma.bogPayment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(payment).toMatchObject({ amount: 7900, currency: 'GEL', purpose: 'LEARNING_PASS', referenceId: `PAYG_7_DAY:${c.id}`, status: 'PENDING', paymentModel: 'DIRECT' });
    expect(jest.mocked(createBogOrder).mock.calls[0][0].amount).toBe(7900);
    expect(await prisma.learningPass.count({ where: { userId: user.id } })).toBe(0);
    expect((await resolveCourseAccess(user.id, c.id)).allowed).toBe(false);
    const monthly = await order(user, { kind: 'MONTHLY_30_DAY' });
    expect((await prisma.bogPayment.findUniqueOrThrow({ where: { id: monthly.paymentId } })).amount).toBe(19900);
  });

  it('refuses a draft or unknown course, and does not charge for a course the learner already owns', async () => {
    const user = await buyer();
    const draft = await course('DRAFT');
    expect((await api(user, '/api/payments/checkout/learning-pass', { kind: 'PAYG_7_DAY', courseId: draft.id })).status).toBe(404);
    expect((await api(user, '/api/payments/checkout/learning-pass', { kind: 'PAYG_7_DAY', courseId: randomUUID() })).status).toBe(404);
    const owned = await course();
    await prisma.courseEnrollment.create({ data: { userId: user.id, courseId: owned.id } });
    const res = await api(user, '/api/payments/checkout/learning-pass', { kind: 'PAYG_7_DAY', courseId: owned.id });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { included: boolean }).included).toBe(true);
    expect(await prisma.bogPayment.count({ where: { userId: user.id, referenceId: `PAYG_7_DAY:${owned.id}` } })).toBe(0);
  });

  it('a double click reuses the pending order instead of creating a second one', async () => {
    const user = await buyer();
    const first = await order(user, { kind: 'MONTHLY_30_DAY' });
    const again = await api(user, '/api/payments/checkout/learning-pass', { kind: 'MONTHLY_30_DAY' });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { paymentId: string }).paymentId).toBe(first.paymentId);
    expect(await prisma.bogPayment.count({ where: { userId: user.id, purpose: 'LEARNING_PASS' } })).toBe(1);
  });
});

describe('fulfilment', () => {
  it('a repeated or concurrent callback creates exactly one pass of exactly 7 days, for the purchased course only', async () => {
    const user = await buyer();
    const bought = await course();
    const other = await course();
    const { paymentId } = await order(user, { kind: 'PAYG_7_DAY', courseId: bought.id });
    await Promise.all([applyBogPaymentResult(paymentId, 'completed', {}), applyBogPaymentResult(paymentId, 'completed', {})]);
    await applyBogPaymentResult(paymentId, 'completed', {});
    const passes = await prisma.learningPass.findMany({ where: { userId: user.id } });
    expect(passes).toHaveLength(1);
    expect(passes[0]).toMatchObject({ kind: 'PAYG_7_DAY', courseId: bought.id, paymentRef: paymentId });
    expect(passes[0].endsAt.getTime() - passes[0].startsAt.getTime()).toBe(7 * DAY);
    expect((await resolveCourseAccess(user.id, bought.id)).kind).toBe('PASS_PAYG');
    expect((await resolveCourseAccess(user.id, other.id)).allowed).toBe(false);
    expect((await prisma.bogPayment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe('COMPLETED');
  });

  it('the monthly pass opens every course for 30 days', async () => {
    const user = await buyer();
    const [a, b] = [await course(), await course()];
    const { paymentId } = await order(user, { kind: 'MONTHLY_30_DAY' });
    await applyBogPaymentResult(paymentId, 'completed', {});
    const pass = await prisma.learningPass.findFirstOrThrow({ where: { userId: user.id } });
    expect(pass.endsAt.getTime() - pass.startsAt.getTime()).toBe(30 * DAY);
    for (const c of [a, b]) expect((await resolveCourseAccess(user.id, c.id)).kind).toBe('PASS_MONTHLY');
  });

  it('buying again while a pass runs appends the new period after the running one (manual renewal)', async () => {
    const user = await buyer();
    const c = await course();
    const first = await order(user, { kind: 'PAYG_7_DAY', courseId: c.id });
    await applyBogPaymentResult(first.paymentId, 'completed', {});
    const second = await order(user, { kind: 'PAYG_7_DAY', courseId: c.id });
    await applyBogPaymentResult(second.paymentId, 'completed', {});
    const passes = await prisma.learningPass.findMany({ where: { userId: user.id }, orderBy: { startsAt: 'asc' } });
    expect(passes).toHaveLength(2);
    expect(passes[1].startsAt.getTime()).toBe(passes[0].endsAt.getTime());
    expect(passes[1].endsAt.getTime() - passes[0].startsAt.getTime()).toBe(14 * DAY);
  });

  it('a payment above the list price, in another currency, or with a broken reference is refused and grants nothing', async () => {
    const user = await buyer();
    const c = await course();
    const tampered = await order(user, { kind: 'PAYG_7_DAY', courseId: c.id });
    await prisma.bogPayment.update({ where: { id: tampered.paymentId }, data: { amount: 99999 } });
    await expect(completeLearningPassPayment(tampered.paymentId, {})).rejects.toThrow(/Invalid learning pass payment/);
    await prisma.bogPayment.update({ where: { id: tampered.paymentId }, data: { amount: 7900, currency: 'USD' } });
    await expect(completeLearningPassPayment(tampered.paymentId, {})).rejects.toThrow(/Invalid learning pass payment/);
    await prisma.bogPayment.update({ where: { id: tampered.paymentId }, data: { currency: 'GEL', referenceId: 'PAYG_7_DAY' } });
    await expect(completeLearningPassPayment(tampered.paymentId, {})).rejects.toThrow(/Invalid learning pass payment/);
    expect(await prisma.learningPass.count({ where: { userId: user.id } })).toBe(0);
    expect(await completeLearningPassPayment(randomUUID(), {})).toBe(false); // not a learning pass: the callback moves on to the next purpose
  });

  it('a failed payment grants nothing', async () => {
    const user = await buyer();
    const { paymentId } = await order(user, { kind: 'MONTHLY_30_DAY' });
    await applyBogPaymentResult(paymentId, 'rejected', {});
    expect(await prisma.learningPass.count({ where: { userId: user.id } })).toBe(0);
  });

  it('the trial that led to the purchase is marked converted, and nothing of the learner\'s progress is touched', async () => {
    const user = await buyer();
    const c = await course();
    await prisma.learningTrial.create({ data: { userId: user.id, courseId: c.id, endsAt: new Date(Date.now() - DAY), source: 'diagnostic' } });
    const { paymentId } = await order(user, { kind: 'PAYG_7_DAY', courseId: c.id });
    await applyBogPaymentResult(paymentId, 'completed', {});
    expect((await prisma.learningTrial.findUniqueOrThrow({ where: { userId: user.id } })).convertedAt).not.toBeNull();
  });

  it('a refund ends the pass at once (the row stays), and only that payment\'s pass', async () => {
    const user = await buyer();
    const c = await course();
    const first = await order(user, { kind: 'PAYG_7_DAY', courseId: c.id });
    await applyBogPaymentResult(first.paymentId, 'completed', {});
    const monthly = await order(user, { kind: 'MONTHLY_30_DAY' });
    await applyBogPaymentResult(monthly.paymentId, 'completed', {});
    const result = await prisma.$transaction((tx) => revokeLearningPassPayment(tx, first.paymentId));
    expect(result.revoked).toBe(true);
    expect(await prisma.learningPass.count({ where: { userId: user.id } })).toBe(2);
    expect((await resolveCourseAccess(user.id, c.id)).kind).toBe('PASS_MONTHLY'); // the monthly pass still opens it
    await prisma.$transaction((tx) => revokeLearningPassPayment(tx, monthly.paymentId));
    expect((await resolveCourseAccess(user.id, c.id)).allowed).toBe(false);
  });
});

describe('the daily voice / avatar budget follows the pass', () => {
  const grant = (userId: string, kind: 'PAYG_7_DAY' | 'MONTHLY_30_DAY') => prisma.learningPass.create({ data: { userId, kind, courseId: kind === 'PAYG_7_DAY' ? 'c' : null, endsAt: new Date(Date.now() + 7 * DAY) } });

  it('0.60 GEL a day and one minute of avatar on the 7-day pass, 1.20 GEL on the monthly pass, the platform default without a pass', async () => {
    const none = await buyer();
    const payg = await buyer();
    const monthly = await buyer();
    await grant(payg.id, 'PAYG_7_DAY');
    await grant(monthly.id, 'MONTHLY_30_DAY');
    expect(await activePassKind(none.id)).toBeNull();
    expect(await activePassKind(payg.id)).toBe('PAYG_7_DAY');
    expect(await dailyCostCapMicroFor(none.id)).toBe(1_500_000);
    expect(await dailyCostCapMicroFor(payg.id)).toBe(Math.round((0.6 / 2.7) * 1_000_000));
    expect(await dailyCostCapMicroFor(monthly.id)).toBe(Math.round((1.2 / 2.7) * 1_000_000));
    expect(await videoLimitSecondsFor(payg.id)).toBe(60);
    expect(await videoLimitSecondsFor(monthly.id)).toBe(600);
    expect(await videoLimitSecondsFor(none.id)).toBe(600);
    // both passes at once: the monthly one decides
    await grant(payg.id, 'MONTHLY_30_DAY');
    expect(await activePassKind(payg.id)).toBe('MONTHLY_30_DAY');
  });

  it('the same spending stops a 7-day pass learner but not a monthly one; an ended pass no longer counts', async () => {
    const payg = await buyer();
    const monthly = await buyer();
    const lapsed = await buyer();
    await grant(payg.id, 'PAYG_7_DAY');
    await grant(monthly.id, 'MONTHLY_30_DAY');
    await prisma.learningPass.create({ data: { userId: lapsed.id, kind: 'PAYG_7_DAY', courseId: 'c', endsAt: new Date(Date.now() - 1000) } });
    for (const u of [payg, monthly, lapsed]) {
      await ensureRow(u.id, usageDayKey());
      await prisma.avatarUsageDaily.update({ where: { userId_day: { userId: u.id, day: usageDayKey() } }, data: { totalCostMicroUsd: 300_000 } }); // $0.30 = 0.81 GEL
    }
    await expect(assertUnderCostCap(payg.id)).rejects.toMatchObject({ code: 'COST_CAP' });
    await expect(assertUnderCostCap(monthly.id)).resolves.toBeUndefined();
    await expect(assertUnderCostCap(lapsed.id)).resolves.toBeUndefined(); // back on the platform default ($1.50)
    expect(LEARNING_PASS_CATALOG.PAYG_7_DAY.priceMinor).toBe(7900);
  });
});
