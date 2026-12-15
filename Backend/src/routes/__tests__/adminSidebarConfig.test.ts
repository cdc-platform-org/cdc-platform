/**
 * /api/admin/sidebar-config: who may read and change the removed admin menu entries, what is refused, and that the
 * generic CMS routes cannot be used as a side door to the same row.
 */
import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import adminSidebarConfig from '../admin/adminSidebarConfig';
import adminCms from '../admin/adminCms';
import publicContent from '../siteContent';
import { errorHandler } from '../../middleware/errorHandler';

const PAGE = 'admin-sidebar';
let server: Server;
let url: string;
let superToken: string;
let managerToken: string;
let memberToken: string;
let original: Awaited<ReturnType<typeof prisma.siteContent.findUnique>>;

beforeAll(async () => {
  original = await prisma.siteContent.findUnique({ where: { page: PAGE } });
  await prisma.siteContent.deleteMany({ where: { page: PAGE } });
  const token = (user: { id: string; role: string; email: string }) =>
    jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '5m' });
  superToken = token(await createUser({ adminRole: 'SUPER_ADMIN' }));
  managerToken = token(await createUser({ adminRole: 'MANAGER' }));
  memberToken = token(await createUser());
  const app = express();
  app.use(express.json());
  app.use('/api/admin/sidebar-config', adminSidebarConfig);
  app.use('/api/admin/cms', adminCms);
  app.use('/api/site-content', publicContent);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await prisma.siteContent.deleteMany({ where: { page: PAGE } });
  if (original) {
    const content = original.content === null ? Prisma.JsonNull : original.content;
    await prisma.siteContent.create({ data: { ...original, content } });
  }
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

const call = (path: string, token: string, method = 'GET', body?: unknown) =>
  fetch(`${url}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const read = async (token: string) => ((await (await call('/api/admin/sidebar-config', token)).json()) as any).data;
const save = (removed: unknown, token = superToken) => call('/api/admin/sidebar-config', token, 'PUT', { removed });

it('is closed to visitors and ordinary members', async () => {
  expect((await call('/api/admin/sidebar-config', '')).status).toBe(401);
  expect((await call('/api/admin/sidebar-config', memberToken)).status).toBe(403);
});

it('starts empty', async () => {
  expect((await read(superToken)).removed).toEqual([]);
});

it('saves removed entries and sections for the whole admin team, without duplicates', async () => {
  const response = await save(['/admin/blog', 'section:career', '/admin/blog']);
  expect(response.status).toBe(200);
  expect((await read(managerToken)).removed).toEqual(['/admin/blog', 'section:career']);
});

it('lets only a SUPER_ADMIN change the menu', async () => {
  expect((await save(['/admin/forum'], managerToken)).status).toBe(403);
});

it.each([
  ['/admin'],
  ['/admin/team'],
  ['/admin/aia/settings'],
  ['section:overview'],
  ['section:aia'],
  ['section:people'],
  ['/dashboard'],
  ['/admin/../x'],
  ['section:nope!'],
])('refuses %s and keeps the stored list', async (key) => {
  await save(['/admin/blog']);
  expect((await save(['/admin/forum', key])).status).toBe(400);
  expect((await read(superToken)).removed).toEqual(['/admin/blog']);
});

it('ignores protected or malformed values already in the database', async () => {
  const content = { removed: ['/admin', '/admin/blog', 7, 'section:aia'] };
  await prisma.siteContent.upsert({ where: { page: PAGE }, create: { page: PAGE, content }, update: { content } });
  expect((await read(superToken)).removed).toEqual(['/admin/blog']);
});

it('cannot be written through the generic CMS or read publicly', async () => {
  await save(['/admin/blog']);
  const viaCms = await call(`/api/admin/cms/${PAGE}`, managerToken, 'PUT', { content: { removed: ['/admin/users'] } });
  expect(viaCms.status).toBe(403);
  expect((await read(superToken)).removed).toEqual(['/admin/blog']);
  expect(((await (await call(`/api/site-content/${PAGE}`, '')).json()) as any).data).toBeNull();
});
