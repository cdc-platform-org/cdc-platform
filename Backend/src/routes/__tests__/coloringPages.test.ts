/** Coloring lifecycle with real credits/ownership and mocked moderation, image generation and storage. */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { startAiToolTrial } from '../../services/marketplace/aiToolTrialService';
import { generateImage } from '../../services/ai/azureImageService';
import { moderateTopic, moderateImage } from '../../services/coloringPages/coloringSafety';
import coloringRouter from '../coloringPages';
import { errorHandler } from '../../middleware/errorHandler';

jest.mock('../../services/ai/azureImageService', () => ({ isAzureImageConfigured: () => true, generateImage: jest.fn() }));
jest.mock('../../services/coloringPages/contentSafety', () => ({ isContentSafetyConfigured: () => true }));
jest.mock('../../services/coloringPages/coloringSafety', () => ({ moderateTopic: jest.fn(), moderateImage: jest.fn() }));
jest.mock('../../services/childrensBook/bookStorageService', () => ({ storeBookAsset: jest.fn().mockResolvedValue(undefined), readBookAsset: jest.fn().mockResolvedValue(Buffer.from('image')), deleteBookAsset: jest.fn().mockResolvedValue(undefined) }));

let server: Server, base: string, sequence = 0;
const userIds: string[] = [];
type User = Awaited<ReturnType<typeof createUser>>;
beforeAll(async () => {
  const app = express(); app.set('trust proxy', true); app.use(express.json()); app.use('/coloring-pages', coloringRouter); app.use(errorHandler);
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  jest.mocked(moderateTopic).mockResolvedValue({ allowed: true, subject: 'A friendly cat', textCostUsd: 0 });
  jest.mocked(moderateImage).mockResolvedValue({ allowed: true, reason: null });
  jest.mocked(generateImage).mockReset();
  jest.mocked(generateImage).mockResolvedValue({ success: true, buffer: Buffer.from('image'), mimeType: 'image/png' } as Awaited<ReturnType<typeof generateImage>>);
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await prisma.user.deleteMany({ where: { id: { in: userIds } } }); await prisma.$disconnect();
});
async function buyer() {
  const user = await createUser({ role: 'Student' }); userIds.push(user.id);
  await prisma.coloringAccount.create({ data: { userId: user.id, freeUsed: true, balance: 2 } });
  return user;
}
function api(user: User, method: string, path: string, body?: unknown) {
  const token = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '5m' });
  return fetch(`${base}/coloring-pages${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Forwarded-For': `198.18.30.${++sequence % 250}` }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
async function balance(user: User) { return (await prisma.coloringAccount.findUniqueOrThrow({ where: { userId: user.id } })).balance; }

test('successful paid generation spends one credit and images/deletion stay owner-only', async () => {
  const owner = await buyer(), other = await buyer();
  const response = await api(owner, 'POST', '/generate', { topic: 'A cat' });
  expect(response.status).toBe(201); expect(await balance(owner)).toBe(1);
  const { page } = await response.json() as { page: { id: string } };
  expect((await api(owner, 'GET', `/${page.id}/image`)).status).toBe(200);
  expect((await api(other, 'GET', `/${page.id}/image`)).status).toBe(404);
  expect((await api(other, 'DELETE', `/${page.id}`)).status).toBe(404);
  expect((await api(owner, 'DELETE', `/${page.id}`)).status).toBe(200);
});

test('blocked topics and failed drawings do not consume purchased credits', async () => {
  const owner = await buyer();
  jest.mocked(moderateTopic).mockResolvedValueOnce({ allowed: false, reason: 'OTHER', textCostUsd: 0 });
  expect((await api(owner, 'POST', '/generate', { topic: 'Blocked topic' })).status).toBe(422);
  expect(await balance(owner)).toBe(2); expect(generateImage).not.toHaveBeenCalled();
  jest.mocked(generateImage).mockResolvedValueOnce({ success: false, errorClassification: 'UNKNOWN', httpStatus: 500 } as Awaited<ReturnType<typeof generateImage>>);
  expect((await api(owner, 'POST', '/generate', { topic: 'A cat' })).status).toBe(502);
  expect(await balance(owner)).toBe(2);
});

test('trial-only generation succeeds with zero purchased credits and spends one trial page', async () => {
  const owner = await buyer();
  // Paid credits take precedence over a trial. Remove them to exercise trial-only access.
  await prisma.coloringAccount.update({ where: { userId: owner.id }, data: { balance: 0 } });
  await startAiToolTrial(owner.id, 'coloring-pages');
  expect((await api(owner, 'POST', '/generate', { topic: 'A cat' })).status).toBe(201);
  expect(await balance(owner)).toBe(0);
  expect((await prisma.aiToolTrial.findUniqueOrThrow({ where: { userId_toolKey: { userId: owner.id, toolKey: 'coloring-pages' } } })).usedUnits).toBe(1);
});
