/**
 * Photos -> PDF over HTTP (POST /api/qr-uploads/images-to-pdf, routes/qrUploads.ts): sign-in, the tier's photo count (free 5 -> 403
 * PLAN_LIMIT_IMAGES above it, plan/admin 30 -> 400 TOO_MANY_IMAGES above it), photo type decided by the bytes, per-photo size, and
 * a real multi-page PDF stored and recorded like an uploaded document behind the counted short link. After the launch promo a free
 * account gets 402 PLAN_REQUIRED (Photos -> PDF is a photo code; only link codes stay free). The promo is switched with env
 * LEGO_QR_PROMO_UNTIL (read on every call), so these tests do not depend on today's date. Image storage is mocked (the
 * mock keeps the stored bytes so the PDF can be opened); nothing here touches Bunny. The PDF builder itself:
 * services/qrUploads/__tests__/imagesToPdf.test.ts.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import qrUploadRoutes from '../qrUploads';
import { prisma } from '../../lib/prisma';
import { uploadImageWithSize } from '../../services/integrations/imageStorage';
import { QR_PLAN_MONTHLY } from '../../services/payments/qrCodeAccess';

const stored: Buffer[] = [];
jest.mock('../../services/integrations/imageStorage', () => ({
  uploadImageWithSize: jest.fn(async (p: { folderName: string; filename: string; mimetype: string; buffer: Buffer }) => {
    stored.push(p.buffer);
    return { url: `https://cdn.test/${p.folderName}/${p.filename}`, bytes: p.buffer.length, mimetype: p.mimetype };
  }),
  deleteManagedImage: jest.fn(async () => undefined),
}));

const MB = 1024 * 1024;
const SHORT_LINK = /^https?:\/\/[^/]+\/q\/[A-Za-z0-9]{10}$/;

let server: Server;
let base: string;
let planHeaders: Record<string, string>;
let freeHeaders: Record<string, string>;
let adminHeaders: Record<string, string>;
let planUserId: string;
let freeUserId: string;
let adminId: string;
let PNG: Buffer;
let WIDE_JPEG: Buffer;
let WEBP: Buffer;

const bearer = (u: { id: string; email: string }) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: 'Student', email: u.email }, JWT_SECRET, { algorithm: 'HS256' })}` });

type Part = { bytes: Buffer; name?: string };
type PdfAnswer = { code?: string; index?: number; data: { url: string; pages: number; sizeBytes: number }; [key: string]: unknown };
async function postPdf(parts: Part[], auth: Record<string, string> | null, title?: string) {
  const form = new FormData();
  if (title !== undefined) form.append('title', title);
  parts.forEach((p, i) => form.append('images', new Blob([new Uint8Array(p.bytes)], { type: 'image/jpeg' }), p.name ?? `фото ../${i}.jpg`));
  const res = await fetch(`${base}/api/qr-uploads/images-to-pdf`, { method: 'POST', headers: auth ?? {}, body: form });
  return { status: res.status, body: (await res.json()) as PdfAnswer };
}
const photos = (n: number): Part[] => Array.from({ length: n }, () => ({ bytes: PNG }));

/** Runs the tests of the enclosing describe with the launch promo on (cutoff far ahead) or over (cutoff in the past). */
function promo(active: boolean) {
  let saved: string | undefined;
  beforeEach(() => { saved = process.env.LEGO_QR_PROMO_UNTIL; process.env.LEGO_QR_PROMO_UNTIL = active ? '2099-01-01T00:00:00+04:00' : '2020-01-01T00:00:00+04:00'; });
  afterEach(() => { if (saved === undefined) delete process.env.LEGO_QR_PROMO_UNTIL; else process.env.LEGO_QR_PROMO_UNTIL = saved; });
}
const lastPdf = () => PDFDocument.load(stored[stored.length - 1]);

beforeAll(async () => {
  PNG = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#336699' } }).png().toBuffer();
  WIDE_JPEG = await sharp({ create: { width: 60, height: 20, channels: 3, background: '#993366' } }).jpeg().toBuffer();
  WEBP = await sharp({ create: { width: 20, height: 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).webp().toBuffer();
  const planUser = await createUser({});
  planUserId = planUser.id;
  await prisma.bogPayment.create({
    data: {
      bogOrderId: `test-pdf-${planUser.id}`, userId: planUserId, purpose: 'QR_CODE', paymentModel: 'DIRECT', referenceId: QR_PLAN_MONTHLY,
      amount: 2900, currency: 'GEL', status: 'COMPLETED', completedAt: new Date(),
    },
  });
  const freeUser = await createUser({});
  freeUserId = freeUser.id;
  const adminUser = await createUser({ adminRole: 'SUPER_ADMIN' });
  adminId = adminUser.id;
  planHeaders = bearer(planUser);
  freeHeaders = bearer(freeUser);
  adminHeaders = bearer(adminUser);
  const app = express();
  app.use('/api/qr-uploads', qrUploadRoutes);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  const ids = [planUserId, freeUserId, adminId];
  await prisma.qrUpload.deleteMany({ where: { userId: { in: ids } } });
  await prisma.bogPayment.deleteMany({ where: { userId: planUserId } });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(async () => {
  (uploadImageWithSize as jest.Mock).mockClear();
  // Keeps every account far from its storage quota and daily upload limit.
  await prisma.qrUpload.deleteMany({ where: { userId: { in: [planUserId, freeUserId, adminId] } } });
});

describe('POST /api/qr-uploads/images-to-pdf: access and plan limits', () => {
  promo(true);

  it('requires sign-in', async () => {
    expect((await postPdf(photos(1), null)).status).toBe(401);
  });

  it('free account: up to 5 photos make a 5-page PDF, stored as a document behind the counted short link', async () => {
    const { status, body } = await postPdf(photos(5), freeHeaders);
    expect(status).toBe(201);
    expect(body.data.url).toMatch(SHORT_LINK);
    expect(body.data.pages).toBe(5);
    expect((await lastPdf()).getPageCount()).toBe(5);
    const row = await prisma.qrUpload.findUniqueOrThrow({ where: { publicId: body.data.url.split('/q/')[1] } });
    expect(row).toMatchObject({ userId: freeUserId, kind: 'document', mimeType: 'application/pdf', sizeBytes: body.data.sizeBytes });
    // Generated name only: the original "фото ../0.jpg" never reaches storage.
    expect(row.url).toMatch(/^https:\/\/cdn\.test\/qr-uploads\/document-\d+-[0-9a-f-]{36}\.pdf$/);
  });

  it('free account: 6 photos are refused with 403 PLAN_LIMIT_IMAGES and nothing is stored', async () => {
    const { status, body } = await postPdf(photos(6), freeHeaders);
    expect(status).toBe(403);
    expect(body).toMatchObject({ code: 'PLAN_LIMIT_IMAGES', tier: 'free', maxImages: 5, planMaxImages: 30 });
    expect(uploadImageWithSize).not.toHaveBeenCalled();
    expect(await prisma.qrUpload.count({ where: { userId: freeUserId } })).toBe(0);
  });

  it('active plan: 6 photos and the full 30 are allowed', async () => {
    const six = await postPdf(photos(6), planHeaders);
    expect(six.status).toBe(201);
    expect((await lastPdf()).getPageCount()).toBe(6);
    const thirty = await postPdf(photos(30), planHeaders);
    expect(thirty.status).toBe(201);
    expect((await lastPdf()).getPageCount()).toBe(30);
  });

  it('active plan: 31 photos are refused with 400 TOO_MANY_IMAGES', async () => {
    const { status, body } = await postPdf(photos(31), planHeaders);
    expect(status).toBe(400);
    expect(body).toMatchObject({ code: 'TOO_MANY_IMAGES', maxImages: 30 });
    expect(uploadImageWithSize).not.toHaveBeenCalled();
  });

  it('platform admin: plan limits (6 photos allowed)', async () => {
    expect((await postPdf(photos(6), adminHeaders)).status).toBe(201);
  });
});

describe('POST /api/qr-uploads/images-to-pdf: after the promo', () => {
  promo(false);

  it('free account: 402 PLAN_REQUIRED before reading the photos, nothing stored', async () => {
    const { status, body } = await postPdf(photos(2), freeHeaders);
    expect(status).toBe(402);
    expect(body).toMatchObject({ code: 'PLAN_REQUIRED' });
    expect(uploadImageWithSize).not.toHaveBeenCalled();
    expect(await prisma.qrUpload.count({ where: { userId: freeUserId } })).toBe(0);
  });

  it('a plan account and an admin still build PDFs', async () => {
    expect((await postPdf(photos(6), planHeaders)).status).toBe(201);
    expect((await postPdf(photos(2), adminHeaders)).status).toBe(201);
  });
});

describe('POST /api/qr-uploads/images-to-pdf: files and output', () => {
  // These use the free account, which uploads only while the promo runs.
  promo(true);

  it('keeps the page order and each photo\'s shape (PNG, JPEG and transparent WebP mixed)', async () => {
    const { status } = await postPdf([{ bytes: WIDE_JPEG }, { bytes: WEBP }, { bytes: PNG }], freeHeaders, '  მენიუ\u0000 2026 ');
    expect(status).toBe(201);
    const pdf = await lastPdf();
    expect(pdf.getPages().map((p) => Math.round((p.getWidth() / p.getHeight()) * 100) / 100)).toEqual([3, 0.5, 1.5]);
    expect(pdf.getTitle()).toBe('მენიუ 2026');
  });

  it('refuses a file that is not a photo, whatever its name says, and points at it', async () => {
    const { status, body } = await postPdf([{ bytes: PNG }, { bytes: Buffer.from('%PDF-1.7 not a photo'), name: 'photo.jpg' }], freeHeaders);
    expect(status).toBe(400);
    expect(body).toMatchObject({ code: 'INVALID_IMAGE', index: 1 });
    expect(uploadImageWithSize).not.toHaveBeenCalled();
  });

  it('refuses photo magic bytes followed by junk (must really decode)', async () => {
    const fake = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const { status, body } = await postPdf([{ bytes: fake }], freeHeaders);
    expect(status).toBe(400);
    expect(body).toMatchObject({ code: 'INVALID_IMAGE', index: 0 });
    expect(uploadImageWithSize).not.toHaveBeenCalled();
  });

  it('refuses a photo over the per-photo limit with 413 IMAGE_TOO_LARGE', async () => {
    const huge = Buffer.concat([PNG, Buffer.alloc(10 * MB)]);
    const { status, body } = await postPdf([{ bytes: huge }], freeHeaders);
    expect(status).toBe(413);
    expect(body).toMatchObject({ code: 'IMAGE_TOO_LARGE', maxMb: 10 });
  });

  it('refuses an account whose storage is already full before building (413 STORAGE_LIMIT)', async () => {
    await prisma.qrUpload.create({
      data: { userId: freeUserId, kind: 'document', mimeType: 'application/pdf', sizeBytes: 20 * MB, sha256: 'x'.repeat(64), url: 'https://cdn.test/qr-uploads/full.pdf', publicId: 'FullQuota1' },
    });
    const { status, body } = await postPdf(photos(2), freeHeaders);
    expect(status).toBe(413);
    expect(body.code).toBe('STORAGE_LIMIT');
    expect(uploadImageWithSize).not.toHaveBeenCalled();
  });

  it('asks for at least one photo', async () => {
    const { status, body } = await postPdf([], freeHeaders, 'only a title');
    expect(status).toBe(400);
    expect(body.code).toBe('NO_IMAGES');
  });

  it('the single-file upload still works next to it (route order)', async () => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(PNG)]), 'a.png');
    const res = await fetch(`${base}/api/qr-uploads/image`, { method: 'POST', headers: freeHeaders, body: form });
    expect(res.status).toBe(201);
  });
});
