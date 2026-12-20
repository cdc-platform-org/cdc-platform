/**
 * LEGO QR photo viewer and the paid removal of its CDC corner button, through the real routes:
 *   GET   /api/qr-view/:publicId          (routes/qrViewer.ts, services/qrUploads/qrViewer.ts)
 *   PATCH /api/qr-uploads/:publicId/branding  (routes/qrUploads.ts, services/qrUploads/qrBranding.ts)
 * Uploads go through POST /api/qr-uploads/images-to-pdf and /image, so the viewer data is what a real upload stores. Storage is mocked
 * (no CDN); the plan is a COMPLETED QR_CODE payment row, as the bank callback leaves it. Runs during the real promo (before 2027-04-01),
 * which is the point of the branding tests: removing the button must need a plan even while every code is free.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { prisma } from '../../lib/prisma';
import qrUploadRoutes from '../qrUploads';
import qrViewerRoutes from '../qrViewer';
import { errorHandler } from '../../middleware/errorHandler';
import { deleteManagedImage, uploadImageWithSize } from '../../services/integrations/imageStorage';
import { QR_PLAN_MONTHLY } from '../../services/payments/qrCodeAccess';
import { isQrPromoActive } from '../../services/payments/qrPromo';
import { monthKey, resetQrOpenDedupe } from '../../services/qrUploads/qrTraffic';
import { takeDownQrUpload, usedQrBytes } from '../../services/qrUploads/qrUploadRecords';

jest.mock('../../services/integrations/imageStorage', () => ({
  uploadImageWithSize: jest.fn(async (p: { folderName: string; filename: string; mimetype: string; buffer: Buffer }) => (
    { url: `https://cdn.test/${p.folderName}/${p.filename}`, bytes: p.buffer.length, mimetype: p.mimetype }
  )),
  deleteManagedImage: jest.fn(async () => undefined),
}));

const GB = 1024 * 1024 * 1024;
const SITE = (process.env.FRONTEND_URL || 'https://cdc.org.ge').replace(/\/+$/, '');

type Viewer = { title: string | null; pages: { url: string; width: number | null; height: number | null }[]; pdfUrl: string | null; showCdcButton: boolean };
type Upload = { url: string; viewerUrl: string | null; publicId: string; brandingRemoved: boolean; pages?: number };

let server: Server;
let base: string;
let ip = 0;
let free: { id: string; email: string };
let plan: { id: string; email: string };
let other: { id: string; email: string };
let admin: { id: string; email: string };
let PNG_WIDE: Buffer;
let PNG_TALL: Buffer;
let PNG_SQUARE: Buffer;

const bearer = (u: { id: string; email: string }) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: 'Student', email: u.email }, JWT_SECRET, { algorithm: 'HS256' })}` });

async function uploadPhotos(user: { id: string; email: string }, photos: Buffer[], title?: string): Promise<Upload> {
  const form = new FormData();
  if (title) form.append('title', title);
  photos.forEach((p, i) => form.append('images', new Blob([new Uint8Array(p)], { type: 'image/png' }), `p${i}.png`));
  const res = await fetch(`${base}/api/qr-uploads/images-to-pdf`, { method: 'POST', headers: bearer(user), body: form });
  expect(res.status).toBe(201);
  return ((await res.json()) as { data: Upload }).data;
}

async function uploadFile(user: { id: string; email: string }, kind: 'image' | 'document', bytes: Buffer, name: string): Promise<Upload> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)]), name);
  const res = await fetch(`${base}/api/qr-uploads/${kind}`, { method: 'POST', headers: bearer(user), body: form });
  expect(res.status).toBe(201);
  return ((await res.json()) as { data: Upload }).data;
}

/** One viewer open; a new visitor address each time unless `from` is given. */
async function view(publicId: string, from = `198.51.100.${(++ip % 250) + 1}`) {
  const res = await fetch(`${base}/api/qr-view/${publicId}`, { headers: { 'X-Forwarded-For': from } });
  return { status: res.status, headers: res.headers, body: (await res.json()) as { data: Viewer; code?: string } };
}

async function setBranding(user: { id: string; email: string } | null, publicId: string, body: unknown) {
  const res = await fetch(`${base}/api/qr-uploads/${publicId}/branding`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', ...(user ? bearer(user) : {}) }, body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as { code?: string; data?: { brandingRemoved: boolean } } };
}

const rowOf = (publicId: string) => prisma.qrUpload.findUniqueOrThrow({ where: { publicId } });

beforeAll(async () => {
  PNG_WIDE = await sharp({ create: { width: 60, height: 20, channels: 3, background: '#336699' } }).png().toBuffer();
  PNG_TALL = await sharp({ create: { width: 20, height: 50, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  PNG_SQUARE = await sharp({ create: { width: 30, height: 30, channels: 3, background: '#993366' } }).png().toBuffer();
  free = await createUser({});
  plan = await createUser({});
  other = await createUser({});
  admin = await createUser({ adminRole: 'SUPER_ADMIN' });
  await prisma.bogPayment.create({
    data: {
      bogOrderId: `test-viewer-${plan.id}`, userId: plan.id, purpose: 'QR_CODE', paymentModel: 'DIRECT', referenceId: QR_PLAN_MONTHLY,
      amount: 2900, currency: 'GEL', status: 'COMPLETED', completedAt: new Date(),
    },
  });
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/qr-uploads', qrUploadRoutes);
  app.use('/api/qr-view', qrViewerRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  const ids = [free.id, plan.id, other.id, admin.id];
  await prisma.qrUpload.deleteMany({ where: { userId: { in: ids } } });
  await prisma.qrTrafficMonth.deleteMany({ where: { userId: { in: ids } } });
  await prisma.bogPayment.deleteMany({ where: { userId: plan.id } });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(async () => {
  resetQrOpenDedupe();
  (uploadImageWithSize as jest.Mock).mockClear();
  (deleteManagedImage as jest.Mock).mockClear();
  const ids = [free.id, plan.id, other.id, admin.id];
  await prisma.qrUpload.deleteMany({ where: { userId: { in: ids } } });
  await prisma.qrTrafficMonth.deleteMany({ where: { userId: { in: ids } } });
});

// The free account below uploads photos, which a free account may only do during the launch promo (qrLimits.ts qrUploadLimits):
// pin the promo open (env override, read on every call) so the whole file keeps testing that case after the real cutoff date too.
const savedPromoUntil = process.env.LEGO_QR_PROMO_UNTIL;
beforeAll(() => { process.env.LEGO_QR_PROMO_UNTIL = '2099-01-01T00:00:00Z'; });
afterAll(() => {
  if (savedPromoUntil === undefined) delete process.env.LEGO_QR_PROMO_UNTIL;
  else process.env.LEGO_QR_PROMO_UNTIL = savedPromoUntil;
});

describe('Photos -> PDF: the QR gets the photo page, the photos are kept in order', () => {
  it('answers with the viewer link (the QR target) next to the PDF short link, and stores the pages as web images', async () => {
    const up = await uploadPhotos(free, [PNG_WIDE, PNG_TALL, PNG_SQUARE], 'მენიუ');
    expect(up.viewerUrl).toBe(`${SITE}/qr/${up.publicId}`);
    expect(up.url).toMatch(new RegExp(`/q/${up.publicId}$`));
    expect(up.brandingRemoved).toBe(false);
    const row = await rowOf(up.publicId);
    const pages = row.pageImages as { url: string; bytes: number; width: number; height: number }[];
    expect(pages).toHaveLength(3);
    expect(pages.map((p) => p.width / p.height)).toEqual([3, 0.4, 1]);
    expect(row.pageImageBytes).toBe(pages.reduce((s, p) => s + p.bytes, 0));
    expect(row).toMatchObject({ kind: 'document', mimeType: 'application/pdf', title: 'მენიუ' });
    // The pages are stored first and the PDF last; the pages and the PDF all count against the storage quota.
    const calls = (uploadImageWithSize as jest.Mock).mock.calls.map((c) => c[0].mimetype);
    expect(calls).toEqual(['image/jpeg', 'image/jpeg', 'image/jpeg', 'application/pdf']);
    expect(await usedQrBytes(free.id)).toBe(row.sizeBytes + row.pageImageBytes);
  });

  it('a failure while storing the pages deletes what was stored and records nothing', async () => {
    (uploadImageWithSize as jest.Mock)
      .mockImplementationOnce(async (p: { folderName: string; filename: string; mimetype: string; buffer: Buffer }) => ({ url: `https://cdn.test/${p.folderName}/${p.filename}`, bytes: p.buffer.length, mimetype: p.mimetype }))
      .mockRejectedValueOnce(new Error('cdn down'));
    const form = new FormData();
    [PNG_WIDE, PNG_TALL].forEach((p, i) => form.append('images', new Blob([new Uint8Array(p)], { type: 'image/png' }), `p${i}.png`));
    const res = await fetch(`${base}/api/qr-uploads/images-to-pdf`, { method: 'POST', headers: bearer(free), body: form });
    expect(res.status).toBe(500);
    expect(deleteManagedImage).toHaveBeenCalledTimes(1);
    expect(await prisma.qrUpload.count({ where: { userId: free.id } })).toBe(0);
  });
});

describe('GET /api/qr-view/:publicId', () => {
  it('Photos -> PDF: the pages in order with their sizes, the PDF as a secondary link, the title, and the CDC button for a free QR', async () => {
    const up = await uploadPhotos(free, [PNG_WIDE, PNG_TALL], 'Menu');
    const row = await rowOf(up.publicId);
    const res = await view(up.publicId);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    const stored = row.pageImages as { url: string; width: number; height: number }[];
    expect(res.body.data).toEqual({
      title: 'Menu',
      pages: stored.map(({ url, width, height }) => ({ url, width, height })),
      pdfUrl: up.url,
      showCdcButton: true,
    });
  });

  it('a single photo: its one stored image, no PDF', async () => {
    const up = await uploadFile(free, 'image', PNG_SQUARE, 'logo.png');
    expect(up.viewerUrl).toBe(`${SITE}/qr/${up.publicId}`);
    const row = await rowOf(up.publicId);
    expect((await view(up.publicId)).body.data).toEqual({ title: null, pages: [{ url: row.url, width: null, height: null }], pdfUrl: null, showCdcButton: true });
  });

  it('404 for a malformed or unknown id, a document (no viewer: its QR keeps the short link) and a taken-down upload', async () => {
    expect((await view('nope')).status).toBe(404);
    expect((await view('AAAAAAAAAA')).body.code).toBe('NOT_FOUND');
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 32)]);
    const doc = await uploadFile(free, 'document', pdf, 'a.pdf');
    expect(doc.viewerUrl).toBeNull();
    expect((await view(doc.publicId)).status).toBe(404);
    const up = await uploadPhotos(free, [PNG_WIDE, PNG_TALL]);
    const pages = (await rowOf(up.publicId)).pageImages as { url: string }[];
    expect(await takeDownQrUpload((await rowOf(up.publicId)).id, admin.id)).toBe(true);
    // Taking it down deletes the PDF and every page image from storage.
    expect((deleteManagedImage as jest.Mock).mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(pages.map((p) => p.url)));
    expect(deleteManagedImage).toHaveBeenCalledTimes(pages.length + 1);
    expect((await view(up.publicId)).status).toBe(404);
  });

  it('counts the photos once per visitor against the owner\'s month, and answers 429 TRAFFIC_LIMIT once it is used up', async () => {
    const up = await uploadPhotos(free, [PNG_WIDE, PNG_TALL]);
    const { pageImageBytes } = await rowOf(up.publicId);
    const month = () => prisma.qrTrafficMonth.findUnique({ where: { userId_month: { userId: free.id, month: monthKey() } } });
    await view(up.publicId, '203.0.113.7');
    await view(up.publicId, '203.0.113.7');
    expect(Number((await month())!.bytes)).toBe(pageImageBytes);
    await view(up.publicId, '203.0.113.8');
    expect(Number((await month())!.bytes)).toBe(2 * pageImageBytes);
    await prisma.qrTrafficMonth.update({ where: { userId_month: { userId: free.id, month: monthKey() } }, data: { bytes: BigInt(2 * GB) } });
    const blocked = await view(up.publicId, '203.0.113.9');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('TRAFFIC_LIMIT');
  });
});

describe('CDC corner button: removing it needs a paid QR plan, also during the promo', () => {
  // The promo is pinned open for the whole file (top of the file), so these refusals test the promo case.
  it('the promo runs while these tests run (so the refusals below happen during it)', () => {
    expect(isQrPromoActive()).toBe(true);
  });

  it('PATCH needs sign-in, a { removed: boolean } body and the owner (someone else\'s file is 404)', async () => {
    const up = await uploadPhotos(free, [PNG_WIDE]);
    expect((await setBranding(null, up.publicId, { removed: false })).status).toBe(401);
    expect((await setBranding(free, up.publicId, { removed: 'yes' })).status).toBe(400);
    expect((await setBranding(free, up.publicId, { removed: true, extra: 1 })).status).toBe(400);
    expect((await setBranding(other, up.publicId, { removed: false })).status).toBe(404);
    expect((await setBranding(free, 'AAAAAAAAAA', { removed: false })).status).toBe(404);
  });

  it('a free account (during the promo) gets 402 PREMIUM_REQUIRED, the flag stays false and the viewer keeps the button', async () => {
    const up = await uploadPhotos(free, [PNG_WIDE]);
    const res = await setBranding(free, up.publicId, { removed: true });
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('PREMIUM_REQUIRED');
    expect((await rowOf(up.publicId)).brandingRemoved).toBe(false);
    expect((await view(up.publicId)).body.data.showCdcButton).toBe(true);
    // Showing it (again) is always allowed.
    expect((await setBranding(free, up.publicId, { removed: false })).status).toBe(200);
  });

  it('a plan account: its QR starts without the button, can switch it back on and off', async () => {
    const up = await uploadPhotos(plan, [PNG_WIDE]);
    expect(up.brandingRemoved).toBe(true);
    expect((await view(up.publicId)).body.data.showCdcButton).toBe(false);
    expect((await setBranding(plan, up.publicId, { removed: false })).body.data).toEqual({ publicId: up.publicId, brandingRemoved: false });
    expect((await view(up.publicId)).body.data.showCdcButton).toBe(true);
    expect((await setBranding(plan, up.publicId, { removed: true })).status).toBe(200);
    expect((await view(up.publicId)).body.data.showCdcButton).toBe(false);
  });

  it('when the plan ends the button comes back by itself, even though the flag stays set', async () => {
    const up = await uploadPhotos(plan, [PNG_WIDE]);
    expect((await view(up.publicId)).body.data.showCdcButton).toBe(false);
    const payment = await prisma.bogPayment.findFirstOrThrow({ where: { userId: plan.id } });
    await prisma.bogPayment.update({ where: { id: payment.id }, data: { completedAt: new Date(Date.now() - 40 * 86_400_000), createdAt: new Date(Date.now() - 40 * 86_400_000) } });
    try {
      expect((await rowOf(up.publicId)).brandingRemoved).toBe(true);
      expect((await view(up.publicId)).body.data.showCdcButton).toBe(true);
      expect((await setBranding(plan, up.publicId, { removed: true })).status).toBe(402);
    } finally {
      await prisma.bogPayment.update({ where: { id: payment.id }, data: { completedAt: new Date(), createdAt: new Date() } });
    }
  });

  it('a platform admin may remove it', async () => {
    const up = await uploadFile(admin, 'image', PNG_SQUARE, 'a.png');
    expect(up.brandingRemoved).toBe(true);
    expect((await setBranding(admin, up.publicId, { removed: false })).status).toBe(200);
    expect((await setBranding(admin, up.publicId, { removed: true })).status).toBe(200);
    expect((await view(up.publicId)).body.data.showCdcButton).toBe(false);
  });
});
