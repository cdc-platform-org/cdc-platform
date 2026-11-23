// Ended live trainings: hidden from the public "scheduled" list, still
// viewable on the detail page (isEnded), and closed for registration, free
// enrollment and paid checkout (BOG + Stripe) with HTTP 409.
// Rules live in services/learning/liveTrainingSchedule.ts.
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
import stripePaymentsRouter from '../stripePayments';
import liveTrainingsRouter from '../liveTrainings';
import { errorHandler } from '../../middleware/errorHandler';
import { createBogOrder } from '../../services/payments/bogPaymentService';
import { createStripeCheckoutSession } from '../../services/payments/stripePaymentService';
import { isLiveTrainingEnded, notEndedLiveTrainingWhere } from '../../services/learning/liveTrainingSchedule';

jest.mock('../../services/payments/bogPaymentService', () => ({
  ...jest.requireActual('../../services/payments/bogPaymentService'),
  createBogOrder: jest.fn(),
}));
jest.mock('../../services/payments/stripePaymentService', () => ({
  ...jest.requireActual('../../services/payments/stripePaymentService'),
  createStripeCheckoutSession: jest.fn(),
}));
jest.mock('../../services/integrations/emailService', () => ({
  sendLiveTrainingRegistrationEmail: jest.fn().mockResolvedValue(undefined),
  sendLiveTrainingEnrollmentEmail: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../services/integrations/whatsappService', () => ({
  sendRegistrationStatusWhatsApp: jest.fn().mockResolvedValue(undefined),
  formatWhatsAppDate: jest.fn().mockReturnValue('December 2026'),
}));

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let server: Server;
let baseUrl: string;
let requestNumber = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/payments/stripe', stripePaymentsRouter);
  app.use('/payments', paymentsRouter);
  app.use('/live-trainings', liveTrainingsRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(createBogOrder).mockImplementation(async () => ({ bogOrderId: `order-${randomUUID()}`, redirectUrl: 'https://payments.example.test/bog' }));
  jest.mocked(createStripeCheckoutSession).mockImplementation(async () => ({ stripeSessionId: `cs_test_${randomUUID()}`, checkoutUrl: 'https://payments.example.test/stripe' }));
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  await prisma.$disconnect();
});

type User = Awaited<ReturnType<typeof createUser>>;
function request(path: string, method: 'GET' | 'POST', user?: User, body?: unknown) {
  const token = user && jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${++requestNumber}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function training(opts: { scheduledAt: Date; startDate?: Date | null; endDate?: Date | null; price?: number | null }) {
  return prisma.liveTraining.create({ data: {
    title: `Ended-rules training ${randomUUID()}`, description: 'An isolated test training.', category: `EndedRules-${randomUUID()}`,
    published: true, maxCapacity: 20, price: opts.price === undefined ? 10000 : opts.price,
    scheduledAt: opts.scheduledAt, startDate: opts.startDate ?? null, endDate: opts.endDate ?? null,
  } });
}

const now = () => Date.now();
const endedTraining = (price?: number | null) => training({ scheduledAt: new Date(now() - 10 * DAY), endDate: new Date(now() - 9 * DAY), price });

describe('isLiveTrainingEnded', () => {
  const at = new Date('2026-11-23T12:00:00Z');
  const t = (o: { scheduledAt: string; startDate?: string; endDate?: string }) => ({
    scheduledAt: new Date(o.scheduledAt), startDate: o.startDate ? new Date(o.startDate) : null, endDate: o.endDate ? new Date(o.endDate) : null,
  });

  it('uses endDate when set', () => {
    expect(isLiveTrainingEnded(t({ scheduledAt: '2026-11-01T00:00:00Z', endDate: '2026-11-23T11:59:00Z' }), at)).toBe(true);
    expect(isLiveTrainingEnded(t({ scheduledAt: '2026-11-01T00:00:00Z', endDate: '2026-11-23T12:01:00Z' }), at)).toBe(false);
  });

  it('falls back to startDate (then scheduledAt) + 6h without endDate', () => {
    expect(isLiveTrainingEnded(t({ scheduledAt: '2026-11-30T00:00:00Z', startDate: '2026-11-23T05:00:00Z' }), at)).toBe(true);
    expect(isLiveTrainingEnded(t({ scheduledAt: '2026-11-01T00:00:00Z', startDate: '2026-11-23T07:00:00Z' }), at)).toBe(false);
    expect(isLiveTrainingEnded(t({ scheduledAt: '2026-11-23T05:00:00Z' }), at)).toBe(true);
    expect(isLiveTrainingEnded(t({ scheduledAt: '2026-11-23T07:00:00Z' }), at)).toBe(false);
  });

  it('the Prisma filter agrees with the function', async () => {
    const rows = await Promise.all([
      endedTraining(),
      training({ scheduledAt: new Date(now() - 2 * DAY) }),
      training({ scheduledAt: new Date(now() - 2 * DAY), endDate: new Date(now() + DAY) }),
      training({ scheduledAt: new Date(now() - 2 * HOUR) }),
      training({ scheduledAt: new Date(now() + 5 * DAY) }),
    ]);
    const ids = rows.map((r) => r.id);
    const notEnded = await prisma.liveTraining.findMany({ where: { id: { in: ids }, ...notEndedLiveTrainingWhere() }, select: { id: true } });
    const expected = rows.filter((r) => !isLiveTrainingEnded(r)).map((r) => r.id).sort();
    expect(notEnded.map((r) => r.id).sort()).toEqual(expected);
    expect(expected).toHaveLength(3);
  });
});

describe('ended live trainings in the public API', () => {
  it('drops ended trainings from the public list but keeps upcoming and in-progress ones', async () => {
    const category = `EndedList-${randomUUID()}`;
    const make = (o: Parameters<typeof training>[0]) => training(o).then((t) => prisma.liveTraining.update({ where: { id: t.id }, data: { category } }));
    const ended = await make({ scheduledAt: new Date(now() - 10 * DAY), endDate: new Date(now() - 9 * DAY) });
    const pastSingle = await make({ scheduledAt: new Date(now() - 2 * DAY) });
    const running = await make({ scheduledAt: new Date(now() - 2 * DAY), endDate: new Date(now() + 30 * DAY) });
    const upcoming = await make({ scheduledAt: new Date(now() + 5 * DAY) });

    const response = await request(`/live-trainings?category=${encodeURIComponent(category)}`, 'GET');
    expect(response.status).toBe(200);
    const ids = (((await response.json()) as any).data as Array<{ id: string; isEnded: boolean }>).map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining([running.id, upcoming.id]));
    expect(ids).not.toContain(ended.id);
    expect(ids).not.toContain(pastSingle.id);
  });

  it('still serves the detail page of an ended training, flagged isEnded', async () => {
    const ended = await endedTraining();
    const response = await request(`/live-trainings/${ended.id}`, 'GET');
    expect(response.status).toBe(200);
    expect(((await response.json()) as any).data.isEnded).toBe(true);

    const upcoming = await training({ scheduledAt: new Date(now() + 5 * DAY) });
    expect(((await (await request(`/live-trainings/${upcoming.id}`, 'GET')).json()) as any).data.isEnded).toBe(false);
  });

  it('rejects a callback registration with 409 and stores no lead', async () => {
    const ended = await endedTraining();
    const response = await request(`/live-trainings/${ended.id}/register`, 'POST', undefined, { firstName: 'Nino', lastName: 'Test', phone: '599 00 00 01' });
    expect(response.status).toBe(409);
    expect(await prisma.liveTrainingLead.count({ where: { liveTrainingId: ended.id } })).toBe(0);
  });

  it('rejects free self-enrollment with 409', async () => {
    const ended = await endedTraining(null);
    const user = await createUser();
    const response = await request(`/live-trainings/${ended.id}/enroll`, 'POST', user, {});
    expect(response.status).toBe(409);
    expect(await prisma.liveTrainingEnrollment.count({ where: { liveTrainingId: ended.id } })).toBe(0);
  });

  it.each([
    ['BOG', '/payments'],
    ['Stripe', '/payments/stripe'],
  ])('rejects %s checkout with 409 before any gateway order is created', async (_gateway, prefix) => {
    const ended = await endedTraining();
    const buyer = await createUser();
    const response = await request(`${prefix}/checkout/live-training/${ended.id}`, 'POST', buyer, {});
    expect(response.status).toBe(409);
    expect(createBogOrder).not.toHaveBeenCalled();
    expect(createStripeCheckoutSession).not.toHaveBeenCalled();
    expect(await prisma.bogPayment.count({ where: { referenceId: ended.id } })).toBe(0);
    expect(await prisma.stripePayment.count({ where: { referenceId: ended.id } })).toBe(0);
  });

  it('still allows registration for an upcoming training', async () => {
    const upcoming = await training({ scheduledAt: new Date(now() + 5 * DAY) });
    const response = await request(`/live-trainings/${upcoming.id}/register`, 'POST', undefined, { firstName: 'Nino', lastName: 'Test', phone: '599 00 00 02' });
    expect(response.status).toBe(201);
  });
});
