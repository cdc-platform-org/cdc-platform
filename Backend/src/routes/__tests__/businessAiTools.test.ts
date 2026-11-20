/** Business AI regression tests: real ownership/limits/trial accounting, mocked model replies. */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { startAiToolTrial } from '../../services/marketplace/aiToolTrialService';
import { generateAgentReply } from '../../services/ai/businessAiChatService';
import { createAgentSchema } from '../../schemas/agentSchemas';
import agentsRouter from '../agents';
import chatRouter from '../chatApi';
import { errorHandler } from '../../middleware/errorHandler';

jest.mock('../../services/ai/businessAiChatService', () => ({
  ...jest.requireActual('../../services/ai/businessAiChatService'),
  isBusinessAiChatConfigured: () => true, generateAgentReply: jest.fn(),
}));
const reply = jest.mocked(generateAgentReply);
type User = Awaited<ReturnType<typeof createUser>>;
let server: Server, base: string, sequence = 0;
const userIds: string[] = [];
const payload = { name: 'Test agent', systemPrompt: 'Help customers with their questions.', allowedOrigins: ['https://example.test/'] };

beforeAll(async () => {
  const app = express(); app.set('trust proxy', true); app.use(express.json());
  app.use('/api/agents', agentsRouter); app.use('/api/v1', chatRouter); app.use(errorHandler);
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => { reply.mockReset(); reply.mockResolvedValue({ reply: 'Hello from the agent.' }); });
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await prisma.aiToolTrial.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});
async function owner() {
  const user = await createUser({ role: 'Student' }); userIds.push(user.id);
  await startAiToolTrial(user.id, 'chatbot-builder'); return user;
}
function api(user: User | null, method: string, path: string, body?: unknown, origin = 'https://example.test') {
  const token = user && jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '5m' });
  return fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Origin: origin,
    'X-Forwarded-For': `198.18.25.${++sequence % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
async function agentFor(user: User) {
  return prisma.agent.create({ data: { ...payload, businessId: user.id, status: 'ACTIVE', trialEndsAt: new Date(0) } });
}
async function used(userId: string) {
  return (await prisma.aiToolTrial.findUniqueOrThrow({ where: { userId_toolKey: { userId, toolKey: 'chatbot-builder' } } })).usedUnits;
}

test('site URLs become canonical, deduplicated browser origins', () => {
  expect(createAgentSchema.parse({ ...payload, allowedOrigins: ['https://EXAMPLE.test/', 'https://example.test/path', 'https://example.test:443'] }).allowedOrigins).toEqual(['https://example.test']);
  expect(createAgentSchema.safeParse({ ...payload, allowedOrigins: ['javascript:alert(1)'] }).success).toBe(false);
});

test('parallel creation and resuming cannot exceed the one-agent account limit', async () => {
  const user = await owner();
  const created = await Promise.all([api(user, 'POST', '/api/agents', payload), api(user, 'POST', '/api/agents', payload)]);
  expect(created.map(r => r.status).sort()).toEqual([201, 403]);
  await prisma.agent.updateMany({ where: { businessId: user.id }, data: { status: 'PAUSED' } });
  const first = await prisma.agent.findFirstOrThrow({ where: { businessId: user.id } });
  const second = await prisma.agent.create({ data: { ...payload, businessId: user.id, status: 'PAUSED', trialEndsAt: new Date(0) } });
  const resumed = await Promise.all([api(user, 'PUT', `/api/agents/${first.id}`, { status: 'ACTIVE' }), api(user, 'PUT', `/api/agents/${second.id}`, { status: 'ACTIVE' })]);
  expect(resumed.map(r => r.status).sort()).toEqual([200, 403]);
  expect(await prisma.agent.count({ where: { businessId: user.id, status: 'ACTIVE' } })).toBe(1);
});

test('legacy site URLs with a trailing slash work; another origin cannot use the agent', async () => {
  const user = await owner(), agent = await agentFor(user);
  const allowed = await api(null, 'GET', `/api/v1/agents/${agent.id}/config`);
  expect(allowed.status).toBe(200);
  expect(await allowed.json()).toMatchObject({ available: true });
  const denied = await api(null, 'POST', '/api/v1/chat', { agentId: agent.id, message: 'Hello', visitorRef: 'visitor' }, 'https://unrelated.test');
  expect(denied.status).toBe(403);
  expect(reply).not.toHaveBeenCalled(); expect(await used(user.id)).toBe(0);
});

test('one successful chat reply spends one trial message', async () => {
  const user = await owner(), agent = await agentFor(user);
  const response = await api(null, 'POST', '/api/v1/chat', { agentId: agent.id, message: 'Hello', visitorRef: 'visitor' });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ reply: 'Hello from the agent.' });
  expect(await used(user.id)).toBe(1);
});

test('monthly cap responses do not spend trial messages or call the provider', async () => {
  const user = await owner(), agent = await agentFor(user);
  const conversation = await prisma.agentConversation.create({ data: { agentId: agent.id, visitorRef: 'visitor' } });
  await prisma.agentMessage.createMany({ data: Array.from({ length: 2000 }, () => ({ conversationId: conversation.id, role: 'ASSISTANT' as const, content: 'Prior reply' })) });
  const response = await api(null, 'POST', '/api/v1/chat', { agentId: agent.id, message: 'Hello', visitorRef: 'visitor' });
  expect(await response.json()).toMatchObject({ unavailable: true, reason: 'MESSAGE_LIMIT_REACHED' });
  expect(await used(user.id)).toBe(0); expect(reply).not.toHaveBeenCalled();
});

test('provider failure refunds the trial reservation', async () => {
  const user = await owner(), agent = await agentFor(user);
  reply.mockRejectedValueOnce(new Error('Provider unavailable'));
  const response = await api(null, 'POST', '/api/v1/chat', { agentId: agent.id, message: 'Hello', visitorRef: 'visitor' });
  expect(response.status).toBe(502);
  for (let attempt = 0; attempt < 50 && await used(user.id) !== 0; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
  expect(await used(user.id)).toBe(0);
});
