// Children's book + the 7-day trial: max 3 free books, never the animation
// add-on, and a normal paid checkout (exact page/add-on price) afterwards.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import childrensBookRoutes from '../childrensBook';
import paymentsRouter from '../payments';
import digitalToolsRouter from '../digitalTools';
import { errorHandler } from '../../middleware/errorHandler';
import { createBogOrder } from '../../services/payments/bogPaymentService';

jest.mock('../../services/payments/bogPaymentService', () => ({ ...jest.requireActual('../../services/payments/bogPaymentService'), createBogOrder: jest.fn() }));
jest.mock('../../services/childrensBook/bookMockConfig', () => ({ ...jest.requireActual('../../services/childrensBook/bookMockConfig'), isBookDevPaymentSimulationEnabled: () => false }));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base: string;
let n = 0;
const users: string[] = [];

beforeAll(async () => {
  const app = express(); app.set('trust proxy', true); app.use(express.json());
  app.use('/api/childrens-books', childrensBookRoutes); app.use('/api/payments', paymentsRouter); app.use('/api/digital-tools', digitalToolsRouter); app.use(errorHandler);
  server = await new Promise<Server>(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => { jest.mocked(createBogOrder).mockReset(); jest.mocked(createBogOrder).mockImplementation(async () => ({ bogOrderId: `order-${randomUUID()}`, redirectUrl: 'https://payments.example.test/bog' })); });
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await prisma.aiToolTrial.deleteMany({ where: { userId: { in: users } } });
  await prisma.$disconnect();
});

async function call(path: string, user: User, method = 'GET', body?: unknown) {
  const token = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.9.${++n % 250}`, Authorization: `Bearer ${token}` }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
async function approvedBook(user: User, pageCount = 5): Promise<string> {
  const created = await call('/api/childrens-books', user, 'POST', { language: 'EN', title: 'Trial Book', character: { name: 'Nia' }, pageCount });
  const { data } = await created.json() as { data: { id: string } };
  for (const step of ['story-plan', 'story-text/approve', 'character-preview', 'character-approval', 'preview-confirm']) await call(`/api/childrens-books/${data.id}/${step}`, user, 'POST');
  return data.id;
}

test('trial gives exactly 3 free books, then books are paid at 1 GEL per page', async () => {
  const user = await createUser(); users.push(user.id);
  expect((await call('/api/digital-tools/childrens-book/trial', user, 'POST', {})).status).toBe(201);
  for (let i = 0; i < 3; i++) {
    const bookId = await approvedBook(user);
    const res = await call(`/api/payments/checkout/childrens-book/${bookId}`, user, 'POST', {});
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ redirectUrl: null, purchased: true });
  }
  expect(createBogOrder).not.toHaveBeenCalled();
  const trial = await prisma.aiToolTrial.findUnique({ where: { userId_toolKey: { userId: user.id, toolKey: 'childrens-book' } } });
  expect(trial?.usedUnits).toBe(3);
  // Fourth book: a normal paid checkout, 10 pages = 10 GEL.
  const fourth = await approvedBook(user, 10);
  const res = await call(`/api/payments/checkout/childrens-book/${fourth}`, user, 'POST', {});
  expect(res.status).toBe(201);
  expect(jest.mocked(createBogOrder).mock.calls[0][0].amount).toBe(1000);
});

test('a trial book with the animated video add-on is not free and is charged pages + 10 GEL', async () => {
  const user = await createUser(); users.push(user.id);
  await call('/api/digital-tools/childrens-book/trial', user, 'POST', {});
  const bookId = await approvedBook(user, 5);
  await prisma.bookProject.update({ where: { id: bookId }, data: { animationAddOnPurchased: true } });
  const res = await call(`/api/payments/checkout/childrens-book/${bookId}`, user, 'POST', {});
  expect(res.status).toBe(201);
  expect(jest.mocked(createBogOrder).mock.calls[0][0].amount).toBe(500 + 1000);
  const trial = await prisma.aiToolTrial.findUnique({ where: { userId_toolKey: { userId: user.id, toolKey: 'childrens-book' } } });
  expect(trial?.usedUnits).toBe(0);
});

test('catalog shows the book per page with the narration and animation add-ons', async () => {
  const user = await createUser(); users.push(user.id);
  const res = await call('/api/digital-tools/catalog', user);
  const { data } = await res.json() as { data: { key: string; perPageMinor?: number; addOns?: { key: string; priceMinor: number }[] }[] };
  expect(data.find(t => t.key === 'childrens-book')).toMatchObject({ perPageMinor: 100, addOns: [{ key: 'narration', priceMinor: 500 }, { key: 'animation', priceMinor: 1000 }] });
});
