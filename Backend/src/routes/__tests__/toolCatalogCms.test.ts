// The admin Tool Catalog (SiteContent "tool-catalog"): only admins write it, and the store order must be a small whole number.
import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import adminCms from '../admin/adminCms';
import { errorHandler } from '../../middleware/errorHandler';

let server: Server;
let url: string;
let adminToken: string;
let memberToken: string;
let original: Awaited<ReturnType<typeof prisma.siteContent.findUnique>>;
beforeAll(async () => {
  original = await prisma.siteContent.findUnique({ where: { page: 'tool-catalog' } });
  const admin = await createUser({ adminRole: 'MANAGER' });
  const member = await createUser();
  const token = (user: typeof admin) => jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '5m' });
  adminToken = token(admin); memberToken = token(member);
  const app = express(); app.use(express.json()); app.use('/api/admin/cms', adminCms); app.use(errorHandler);
  server = await new Promise<Server>(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (original) {
    const content = original.content === null ? Prisma.JsonNull : original.content;
    await prisma.siteContent.upsert({ where: { page: 'tool-catalog' }, create: { ...original, content }, update: { content, updatedById: original.updatedById, updatedAt: original.updatedAt } });
  } else await prisma.siteContent.deleteMany({ where: { page: 'tool-catalog' } });
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await prisma.$disconnect();
});
const write = (tools: unknown[], token = adminToken) =>
  fetch(`${url}/api/admin/cms/tool-catalog`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ content: { tools } }) });

it('a non-admin cannot change the catalog (e.g. hide a card)', async () => {
  expect((await write([{ slug: 'ai-agents', status: 'DISABLED' }], memberToken)).status).toBe(403);
});

it.each([1.5, '3', 1000, -1000])('rejects store order %p', async (sortOrder) => {
  const res = await write([{ slug: 'ai-agents', status: 'ACTIVE', sortOrder }]);
  expect(res.status).toBe(400);
  expect(((await res.json()) as { message: string }).message).toMatch(/Store order for "ai-agents"/);
});

it('an admin hides "AI agents" alone and orders the cards', async () => {
  const res = await write([{ slug: 'ai-agents', status: 'DISABLED', sortOrder: 5 }, { slug: 'chatbot-builder', status: 'ACTIVE', sortOrder: -2 }, { slug: 'enterprise-ai', status: 'ACTIVE' }]);
  expect(res.status).toBe(200);
  const row = await prisma.siteContent.findUnique({ where: { page: 'tool-catalog' } });
  expect((row?.content as { tools: { slug: string; status: string; sortOrder?: number }[] }).tools).toEqual(expect.arrayContaining([expect.objectContaining({ slug: 'ai-agents', status: 'DISABLED', sortOrder: 5 })]));
});
