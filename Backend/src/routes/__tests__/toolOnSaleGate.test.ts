// "Hidden" in the admin Tool Catalog means not for sale on every path: the AI tool checkout (also with a 100% promo), the
// free trial, the Business AI agent checkout and the AI Agent Suite billing trial. Hiding "AI agents" leaves the chatbot
// builder on sale. createBogOrder is mocked: no real BOG order is placed.
import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import paymentsRouter from '../payments';
import digitalToolsRouter from '../digitalTools';
import billingRouter from '../billing';
import toolAccessRouter from '../toolAccess';
import { errorHandler } from '../../middleware/errorHandler';
import { createBogOrder } from '../../services/payments/bogPaymentService';

jest.mock('../../services/payments/bogPaymentService', () => ({
  ...jest.requireActual('../../services/payments/bogPaymentService'),
  createBogOrder: jest.fn(),
}));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let requestNumber = 0;
let original: Awaited<ReturnType<typeof prisma.siteContent.findUnique>>;

beforeAll(async () => {
  original = await prisma.siteContent.findUnique({ where: { page: 'tool-catalog' } });
  const tools = [{ slug: 'enterprise-ai', status: 'ACTIVE' }, { slug: 'ai-agents', status: 'DISABLED' }, { slug: 'chatbot-builder', status: 'ACTIVE' }, { slug: 'cnc-dxf', status: 'DISABLED' }];
  await prisma.siteContent.upsert({ where: { page: 'tool-catalog' }, create: { page: 'tool-catalog', content: { tools } }, update: { content: { tools } } });
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/payments', paymentsRouter);
  app.use('/api/digital-tools', digitalToolsRouter);
  app.use('/api/billing', billingRouter);
  app.use('/api/tool-access', toolAccessRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(createBogOrder).mockImplementation(async () => ({ bogOrderId: `order-${randomUUID()}`, redirectUrl: 'https://payments.example.test/bog' }));
});

afterAll(async () => {
  if (original) {
    const content = original.content === null ? Prisma.JsonNull : original.content;
    await prisma.siteContent.update({ where: { page: 'tool-catalog' }, data: { content, updatedById: original.updatedById, updatedAt: original.updatedAt } });
  } else await prisma.siteContent.deleteMany({ where: { page: 'tool-catalog' } });
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

function request(path: string, user: User, body: unknown = {}) {
  const token = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.7.${++requestNumber % 250}`, Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

it('a hidden "AI agents" cannot be bought, not even with a 100% promo; the chatbot builder still can', async () => {
  const user = await createUser();
  const code = await prisma.promoCode.create({ data: { code: `AG${randomUUID().slice(0, 8).toUpperCase()}`, discountPercent: 100, applicableType: 'AI_TOOL', applicableTargetIds: ['ai-agents'] } });
  const hidden = await request('/api/payments/checkout/ai-tool/ai-agents', user, { promoCode: code.code });
  expect(hidden.status).toBe(403);
  expect(((await hidden.json()) as { code: string }).code).toBe('TOOL_NOT_AVAILABLE');
  expect(createBogOrder).not.toHaveBeenCalled();
  expect(await prisma.bogPayment.count({ where: { userId: user.id } })).toBe(0);

  const chatbot = await request('/api/payments/checkout/ai-tool/chatbot-builder', user);
  expect(chatbot.status).toBe(201);
  expect(createBogOrder).toHaveBeenCalledTimes(1);
});

it('a hidden tool offers no free trial', async () => {
  const user = await createUser();
  const res = await request('/api/digital-tools/ai-agents/trial', user);
  expect(res.status).toBe(403);
  // The universal auto-trial path (only ecosystem tools such as cnc-dxf have one).
  expect((await request('/api/tool-access/cnc-dxf/trial', user)).status).toBe(403);
  expect(await prisma.aiToolTrial.count({ where: { userId: user.id } }).catch(() => 0)).toBe(0);
});

it('the AI Agent Suite trial and the Business AI agent checkout follow the same switch', async () => {
  const user = await createUser();
  expect((await request('/api/billing/subscriptions/trial', user, { productType: 'AI_AGENT_SUITE', referenceId: randomUUID() })).status).toBe(403);

  await prisma.siteContent.update({ where: { page: 'tool-catalog' }, data: { content: { tools: [{ slug: 'chatbot-builder', status: 'DISABLED' }] } } });
  const res = await request(`/api/payments/checkout/business-ai/${randomUUID()}`, user);
  expect(res.status).toBe(403);
  expect(createBogOrder).not.toHaveBeenCalled();
});
