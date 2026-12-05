/**
 * Landing showcase photos of an ecosystem tool (routes/admin/adminToolShowcase.ts, routes/toolAccess.ts,
 * services/toolAccess/toolShowcaseService.ts): admin-only writes, image type checks (declared AND real bytes),
 * add / text edit / replace / re-order / delete, and the public read. The image store is mocked, so nothing is
 * uploaded; the DB is the throw-away test DB (src/test/setupEnv.ts).
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import toolAccessRouter from '../toolAccess';
import adminToolAccessRouter from '../admin/adminToolAccess';

jest.mock('../../services/integrations/imageStorage', () => {
  let n = 0;
  return {
    uploadImage: jest.fn(async () => `https://cdn.test/tool-showcase/${++n}.webp`),
    deleteManagedImage: jest.fn(async () => undefined),
  };
});
const storage = require('../../services/integrations/imageStorage') as { uploadImage: jest.Mock; deleteManagedImage: jest.Mock };

const TOOL = 'cnc-dxf';
let server: Server;
let base: string;
const users: string[] = [];
type U = Awaited<ReturnType<typeof createUser>>;
type Item = { id: string; imageUrl: string; title: string; description: string };

async function user(overrides: Parameters<typeof createUser>[0] = {}) { const u = await createUser({ role: 'Student', ...overrides }); users.push(u.id); return u; }
const auth = (u: U | null): Record<string, string> => (u ? { Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}` } : {});
const url = (path = '') => `${base}/api/admin/tool-access/configs/${TOOL}/showcase${path}`;
const json = (u: U | null, path: string, method: string, body?: unknown) => fetch(url(path), { method, headers: { 'Content-Type': 'application/json', ...auth(u) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });

function upload(u: U | null, path: string, bytes: Buffer, type: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(bytes)], { type }), type === 'image/png' ? 'a.png' : 'a.bin');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return fetch(url(path), { method: 'POST', headers: auth(u), body: form });
}
const publicList = async () => ((await (await fetch(`${base}/api/tool-access/tools/${TOOL}/showcase`)).json()) as { data: Item[] }).data;

let png: Buffer;
beforeAll(async () => {
  png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#c08040' } }).png().toBuffer();
  const app = express();
  app.use(express.json());
  app.use('/api/tool-access', toolAccessRouter);
  app.use('/api/admin/tool-access', adminToolAccessRouter);
  app.use(errorHandler);
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await prisma.toolAccessConfig.deleteMany({ where: { toolKey: TOOL } });
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.toolAccessConfig.deleteMany({ where: { toolKey: TOOL } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.loginEvent.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

test('admin endpoints refuse a visitor and a normal user; nothing is uploaded', async () => {
  const student = await user();
  expect((await json(null, '', 'GET')).status).toBe(401);
  expect((await json(student, '', 'GET')).status).toBe(403);
  expect((await upload(null, '', png, 'image/png')).status).toBe(401);
  expect((await upload(student, '', png, 'image/png')).status).toBe(403);
  expect((await json(student, '/order', 'PUT', { ids: [] })).status).toBe(403);
  expect((await json(student, '/00000000-0000-4000-8000-000000000000', 'DELETE')).status).toBe(403);
  expect(storage.uploadImage).not.toHaveBeenCalled();
});

test('the public list is empty by default (the landing keeps its built-in pictures) and 404s for an unknown tool', async () => {
  expect(await publicList()).toEqual([]);
  expect((await fetch(`${base}/api/tool-access/tools/nope/showcase`)).status).toBe(404);
});

test('admin: add, edit text, replace, re-order and delete; the public list follows', async () => {
  const admin = await user({ adminRole: 'SUPER_ADMIN' });

  // Wrong declared type, and a "PNG" that is not a picture: refused before anything is stored.
  expect((await upload(admin, '', Buffer.from('%PDF-1.4'), 'application/pdf')).status).toBe(400);
  expect((await upload(admin, '', Buffer.from('not an image'), 'image/png')).status).toBe(400);
  expect(storage.uploadImage).not.toHaveBeenCalled();

  const first = await upload(admin, '', png, 'image/png', { title: 'პორტრეტი ფანერაზე', description: 'ლაზერული ჭრა' });
  expect(first.status).toBe(201);
  await upload(admin, '', png, 'image/png', { title: 'ქართული წარწერა' });
  const third = await upload(admin, '', png, 'image/png', { title: 'აკრილის ბრელოკი' });
  let items = ((await third.json()) as { data: Item[] }).data;
  expect(items.map((i) => i.title)).toEqual(['პორტრეტი ფანერაზე', 'ქართული წარწერა', 'აკრილის ბრელოკი']);
  expect(await publicList()).toEqual(items);

  const edit = await json(admin, `/${items[1].id}`, 'PATCH', { description: 'CNC გრავირება' });
  expect(edit.status).toBe(200);
  expect(((await edit.json()) as { data: Item[] }).data[1]).toMatchObject({ title: 'ქართული წარწერა', description: 'CNC გრავირება' });

  const oldUrl = items[0].imageUrl;
  const replaced = await upload(admin, `/${items[0].id}/image`, png, 'image/png');
  expect(replaced.status).toBe(200);
  expect(((await replaced.json()) as { data: Item[] }).data[0].imageUrl).not.toBe(oldUrl);
  expect(storage.deleteManagedImage).toHaveBeenCalledWith(oldUrl);

  const order = [items[2].id, items[0].id, items[1].id];
  expect((await json(admin, '/order', 'PUT', { ids: order.slice(0, 2) })).status).toBe(400); // must list every photo
  const reordered = await json(admin, '/order', 'PUT', { ids: order });
  expect(reordered.status).toBe(200);
  expect((await publicList()).map((i) => i.id)).toEqual(order);

  items = await publicList();
  const del = await json(admin, `/${items[0].id}`, 'DELETE');
  expect(del.status).toBe(200);
  expect(storage.deleteManagedImage).toHaveBeenCalledWith(items[0].imageUrl);
  expect((await publicList()).map((i) => i.title)).toEqual(['პორტრეტი ფანერაზე', 'ქართული წარწერა']);
  expect((await json(admin, `/${items[0].id}`, 'DELETE')).status).toBe(404);

  // Saving photos never changes the tool's trial settings (the row is created with the registry defaults).
  const config = await prisma.toolAccessConfig.findUnique({ where: { toolKey: TOOL } });
  expect(config).toMatchObject({ autoTrialEnabled: true, defaultTrialDays: 7, trialCredits: 10 });
});
