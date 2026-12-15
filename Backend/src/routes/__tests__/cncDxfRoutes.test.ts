// Photo to CNC DXF over HTTP: the free demo (one watermarked preview, no file), the paid pass (clean preview, 1 credit
// per file, 5 for the AI portrait; monthly credits first, then the never-expiring top-ups), consent for the AI mode,
// refunds when the AI fails, and bad forms that cost nothing.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { AI_TOOL_PAYMENT_NOTE } from '../../config/aiToolSubscriptions';
import cncRouter from '../cncDxf';
import digitalToolsRouter from '../digitalTools';
import { errorHandler } from '../../middleware/errorHandler';
import { generateImage, isAzureImageConfigured } from '../../services/ai/azureImageService';
import { getCreditStatus } from '../../services/aiCredits/creditService';

jest.mock('../../services/ai/azureImageService', () => ({ ...jest.requireActual('../../services/ai/azureImageService'), generateImage: jest.fn(), isAzureImageConfigured: jest.fn() }));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base: string;
let n = 0;
let photo: Buffer;
const users: string[] = [];

const FACE = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="360"><rect width="300" height="360" fill="#fff"/><circle cx="150" cy="180" r="110" fill="none" stroke="#000" stroke-width="30"/><circle cx="110" cy="150" r="16" fill="#000"/><circle cx="190" cy="150" r="16" fill="#000"/></svg>`;

beforeAll(async () => {
  photo = await sharp(Buffer.from(FACE)).png().toBuffer();
  const app = express(); app.set('trust proxy', true); app.use(express.json());
  app.use('/api/cnc-dxf', cncRouter); app.use('/api/digital-tools', digitalToolsRouter); app.use(errorHandler);
  server = await new Promise<Server>(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  jest.mocked(isAzureImageConfigured).mockReturnValue(false);
  jest.mocked(generateImage).mockReset();
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await prisma.aiToolTrial.deleteMany({ where: { userId: { in: users } } });
  await prisma.$disconnect();
});

const bearer = (u: User) => `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}`;
async function post(path: string, user: User | null, fields: Record<string, string> = {}, file: Buffer | null = photo, mime = 'image/png') {
  const form = new FormData();
  if (file) form.append('photo', new Blob([file], { type: mime }), 'portrait.png');
  for (const [k, v] of Object.entries({ widthMm: '120', ...fields })) form.append(k, v);
  return fetch(`${base}${path}`, { method: 'POST', headers: { 'X-Forwarded-For': `198.18.13.${++n % 250}`, ...(user ? { Authorization: bearer(user) } : {}) }, body: form });
}
let lastGrantId = '';
async function holder(): Promise<User> {
  const user = await createUser(); users.push(user.id);
  lastGrantId = (await prisma.accessGrant.create({ data: { userId: user.id, resourceType: 'DIGITAL_TOOL', resourceId: 'cnc-dxf', startsAt: new Date(Date.now() - 1000), expiresAt: new Date(Date.now() + 30 * 86_400_000), note: `${AI_TOOL_PAYMENT_NOTE}c-${user.id}`, createdById: user.id } })).id;
  return user;
}
const used = async (u: User) => (await getCreditStatus(u.id)).monthlyUsed;
const wallet = async (u: User) => (await getCreditStatus(u.id)).topupBalance;

test('needs a login', async () => {
  expect((await post('/api/cnc-dxf/preview', null)).status).toBe(401);
});

test('the free demo: one watermarked preview, then nothing, and never a file', async () => {
  const user = await createUser(); users.push(user.id);
  const start = await fetch(`${base}/api/digital-tools/cnc-dxf/trial`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: bearer(user) }, body: '{}' });
  expect(start.status).toBe(201);

  const first = await post('/api/cnc-dxf/preview', user);
  expect(first.status).toBe(200);
  const raw = await first.text();
  const body = (JSON.parse(raw) as { data: { svg: string | null; image: string; watermarked: boolean; widthMm: number } }).data;
  expect(body.watermarked).toBe(true);
  expect(body.svg).toBeNull(); // no vectors for the free demo, only a raster with the watermark burned in
  expect(body.image).toMatch(/^data:image[/]png;base64,/);
  expect(raw).not.toContain('<path');
  expect((body as { geometry?: unknown }).geometry).toBeNull(); // the raw layers would be as good as the file
  expect(body.widthMm).toBe(120);

  expect((await post('/api/cnc-dxf/preview', user)).status).toBeGreaterThanOrEqual(402); // the one free preview is used
  const file = await post('/api/cnc-dxf/generate', user);
  expect(file.status).toBeGreaterThanOrEqual(402);
  expect(JSON.stringify(await file.json())).not.toContain('LWPOLYLINE');
});

test('a trial user who has not used the preview still cannot download', async () => {
  const user = await createUser(); users.push(user.id);
  await fetch(`${base}/api/digital-tools/cnc-dxf/trial`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: bearer(user) }, body: '{}' });
  const res = await post('/api/cnc-dxf/generate', user);
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ code: 'TRIAL_NO_DOWNLOAD' });
});

test('a pass holder previews clean and downloads a DXF + SVG for 1 credit', async () => {
  const user = await holder();
  const preview = (await (await post('/api/cnc-dxf/preview', user, { preset: 'LEATHER_ACRYLIC', cutShape: 'OVAL' })).json() as any).data;
  expect(preview.watermarked).toBe(false);
  expect(preview.svg).not.toContain('PREVIEW');
  expect(preview.geometry.engrave.length).toBeGreaterThan(10); // the Pre-Flight view gets the layers
  expect(await used(user)).toBe(0); // looking is free

  const res = await post('/api/cnc-dxf/generate', user, { preset: 'LEATHER_ACRYLIC', cutShape: 'OVAL' });
  expect(res.status).toBe(200);
  const data = (await res.json() as any).data;
  expect(data.dxf).toContain('LWPOLYLINE');
  expect(data.dxf).toContain('AC1015');
  expect(data.dxfR12).toContain('AC1009');
  expect(data.dxf.split('\r\n')).toEqual(expect.arrayContaining(['ENGRAVE', 'CUT'])); // the two CAM layers
  expect(data.svg).toContain('<svg');
  expect(data.geometry.cut.length).toBeGreaterThan(10);
  expect(data.stats.layers.CUT.paths).toBe(1);
  expect(data.filenames).toMatchObject({ dxf: expect.stringMatching(/R2000\.dxf$/), dxfR12: expect.stringMatching(/R12\.dxf$/), svg: expect.stringMatching(/\.svg$/), jpg: expect.stringMatching(/\.jpg$/) });
  // The high-resolution JPG comes along as base64 (FF D8 FF = JPEG magic bytes).
  expect([...Buffer.from(data.jpg, 'base64').subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(await used(user)).toBe(1);
});

test('monthly credits are spent first, then the top-up wallet; empty both -> 429; a bad form costs nothing', async () => {
  const user = await holder();
  expect((await post('/api/cnc-dxf/generate', user, { widthMm: '5' })).status).toBe(400); // too small
  expect((await post('/api/cnc-dxf/generate', user, {}, null)).status).toBe(400); // no photo
  expect((await post('/api/cnc-dxf/generate', user, {}, Buffer.from('%PDF-1.4'), 'application/pdf')).status).toBe(400); // not a picture type
  expect((await post('/api/cnc-dxf/generate', user, {}, Buffer.from('not an image'), 'image/png')).status).toBe(422); // lies about being a picture
  await new Promise(resolve => setTimeout(resolve, 250)); // a failed request is refunded right after the response
  expect(await used(user)).toBe(0);

  // 79 of the period's 80 credits already used, and 1 bought credit in the wallet.
  await prisma.aiCreditLedger.create({ data: { userId: user.id, kind: 'SPEND', toolKey: 'cnc-dxf', action: 'cnc-dxf.vector', credits: 79, fromAllowance: 79, periodKey: lastGrantId } });
  await prisma.aiCreditWallet.upsert({ where: { userId: user.id }, update: { topupBalance: 1 }, create: { userId: user.id, topupBalance: 1 } });
  expect((await post('/api/cnc-dxf/generate', user)).status).toBe(200); // the last monthly credit
  expect(await used(user)).toBe(80);
  expect(await wallet(user)).toBe(1);
  expect((await post('/api/cnc-dxf/generate', user)).status).toBe(200); // then the top-up credit
  expect(await wallet(user)).toBe(0);
  const blocked = await post('/api/cnc-dxf/generate', user);
  expect(blocked.status).toBe(429);
  expect(await blocked.json()).toMatchObject({ code: 'CREDITS_EXHAUSTED', needed: 1, available: 0 });
}, 120_000);

test('the AI portrait costs 5 credits, needs consent, and costs nothing when the AI service fails', async () => {
  const user = await holder();
  expect((await post('/api/cnc-dxf/generate-ai', user)).status).toBe(400); // no consent
  expect(await used(user)).toBe(0);

  const down = await post('/api/cnc-dxf/generate-ai', user, { consent: 'true' }); // AI not configured here
  expect(down.status).toBe(501);
  await new Promise(resolve => setTimeout(resolve, 250)); // the refund runs right after the response is sent
  expect(await used(user)).toBe(0); // refunded

  jest.mocked(isAzureImageConfigured).mockReturnValue(true);
  jest.mocked(generateImage).mockResolvedValue({ success: true, buffer: photo, mimeType: 'image/png', deployment: 'test', latencyMs: 1, requestId: null, byteSize: photo.length } as never);
  const ok = await post('/api/cnc-dxf/generate-ai', user, { consent: 'true', preset: 'WOOD_CUT' });
  expect(ok.status).toBe(200);
  const data = (await ok.json() as any).data;
  expect(data.ai).toBe(true);
  expect(data.dxf).toContain('LWPOLYLINE');
  expect(data.stencilPng).toMatch(/^data:image\/png;base64,/); // for free re-tuning on this page
  expect(await used(user)).toBe(5);
  expect(jest.mocked(generateImage).mock.calls[0][0].referenceImages).toHaveLength(1); // the photo went to the model as a reference, nowhere else
});

test('an AI drawing that cannot be traced at these settings is still handed over (and paid): free re-tuning', async () => {
  const user = await holder();
  jest.mocked(isAzureImageConfigured).mockReturnValue(true);
  jest.mocked(generateImage).mockResolvedValue({ success: true, buffer: Buffer.from('not a png'), mimeType: 'image/png', deployment: 'test', latencyMs: 1, requestId: null, byteSize: 9 } as never);
  const res = await post('/api/cnc-dxf/generate-ai', user, { consent: 'true' });
  expect(res.status).toBe(200);
  const data = (await res.json() as { data: { traceError: string; stencilPng: string; dxf?: string } }).data;
  expect(data.traceError).toBe('INVALID_IMAGE');
  expect(data.stencilPng).toMatch(/^data:image[/]png;base64,/);
  expect(data.dxf).toBeUndefined();
  await new Promise(resolve => setTimeout(resolve, 250));
  expect(await used(user)).toBe(5); // the provider was paid, so the credits stay spent
});

test('upload size: a 9 MB phone photo is accepted, more than 15 MB is refused with 413', async () => {
  const user = await holder();
  // Noise at JPEG quality 100 is large on purpose; above the old 8 MB limit, below the new 15 MB one.
  const side = 2600;
  const noise = Buffer.alloc(side * side * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
  const big = await sharp(noise, { raw: { width: side, height: side, channels: 3 } }).jpeg({ quality: 100 }).toBuffer();
  expect(big.length).toBeGreaterThan(8 * 1024 * 1024);
  expect(big.length).toBeLessThan(15 * 1024 * 1024);
  const accepted = await post('/api/cnc-dxf/preview', user, {}, big, 'image/jpeg');
  expect(accepted.status).not.toBe(413); // traced (200) or "too detailed" (422), but never refused for its size

  const tooBig = await post('/api/cnc-dxf/preview', user, {}, Buffer.alloc(15 * 1024 * 1024 + 1024, 1), 'image/png');
  expect(tooBig.status).toBe(413);
}, 60_000);
