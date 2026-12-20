/**
 * QR file uploads over HTTP (POST /api/qr-uploads/:kind) and the counted short link (GET /q/:publicId): auth, type decided by the
 * file bytes (not the client name or Content-Type), per-tier size/storage limits (free vs plan, services/qrUploads/qrLimits.ts),
 * the free tier's lock after the launch promo (only link codes stay free: no upload at all), generated filenames, and the monthly
 * traffic cap. The promo is switched with env LEGO_QR_PROMO_UNTIL (read on every call), so these tests do not depend on today's date. Image storage is mocked; nothing here touches Bunny.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import qrUploadRoutes from '../qrUploads';
import qrFileRoutes from '../qrFiles';
import { prisma } from '../../lib/prisma';
import adminQrUploadRoutes from '../admin/adminQrUploads';
import { uploadImageWithSize as uploadImage, deleteManagedImage } from '../../services/integrations/imageStorage';
import { qrDailyUploadLimit } from '../../services/qrUploads/qrUploadRecords';
import { QR_TIER_LIMITS } from '../../services/qrUploads/qrLimits';
import { monthKey, resetQrOpenDedupe, visitorKey } from '../../services/qrUploads/qrTraffic';
import { QR_PLAN_MONTHLY } from '../../services/payments/qrCodeAccess';

jest.mock('../../services/integrations/imageStorage', () => ({
  // Like the real one, a photo is stored smaller and as WebP (here always 123 bytes); other files byte for byte.
  uploadImageWithSize: jest.fn(async (p: { folderName: string; filename: string; mimetype: string; buffer: Buffer }) => {
    const photo = p.mimetype.startsWith('image/');
    return { url: `https://cdn.test/${p.folderName}/${p.filename}`, bytes: photo ? 123 : p.buffer.length, mimetype: photo ? 'image/webp' : p.mimetype };
  }),
  deleteManagedImage: jest.fn(async () => undefined),
}));

const MB = 1024 * 1024;
const SHORT_LINK = /^https?:\/\/[^/]+\/q\/[A-Za-z0-9]{10}$/;

let server: Server;
let base: string;
let headers: Record<string, string>;
let freeHeaders: Record<string, string>;
let adminHeaders: Record<string, string>;
let userId: string;
let freeUserId: string;
let adminId: string;

const zip = (part: string) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), Buffer.from(`[Content_Types].xml${part}`)]);
const FAKE_PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
let PNG: Buffer;
const PDF = Buffer.from('%PDF-1.7\n' + 'x'.repeat(64));
const MOV = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypqt  '), Buffer.alloc(32)]);
const MP4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(32)]);

const bearer = (u: { id: string; email: string }) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: 'Student', email: u.email }, JWT_SECRET, { algorithm: 'HS256' })}` });

async function post(kind: string, bytes: Buffer, name = 'файл ../x.bin', auth: Record<string, string> | null = headers) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }), name);
  const res = await fetch(`${base}/api/qr-uploads/${kind}`, { method: 'POST', headers: auth ?? {}, body: form });
  return { status: res.status, body: (await res.json()) as any };
}

const publicIdOf = (url: string) => url.split('/q/')[1];

/** Runs the tests of the enclosing describe with the launch promo on (cutoff far ahead) or over (cutoff in the past). */
function promo(active: boolean) {
  let saved: string | undefined;
  beforeEach(() => { saved = process.env.LEGO_QR_PROMO_UNTIL; process.env.LEGO_QR_PROMO_UNTIL = active ? '2099-01-01T00:00:00+04:00' : '2020-01-01T00:00:00+04:00'; });
  afterEach(() => { if (saved === undefined) delete process.env.LEGO_QR_PROMO_UNTIL; else process.env.LEGO_QR_PROMO_UNTIL = saved; });
}
const open = (publicId: string, method = 'GET') => fetch(`${base}/q/${publicId}`, { method, redirect: 'manual' });
const trafficOf = async (uid: string) => Number((await prisma.qrTrafficMonth.findUnique({ where: { userId_month: { userId: uid, month: monthKey() } } }))?.bytes ?? 0);

beforeAll(async () => {
  PNG = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).png().toBuffer();
  const user = await createUser({});
  userId = user.id;
  // A completed monthly plan: the plan tier (video, 25 MB documents, 200 MB, 20 GB traffic).
  await prisma.bogPayment.create({
    data: {
      bogOrderId: `test-${user.id}`, userId, purpose: 'QR_CODE', paymentModel: 'DIRECT', referenceId: QR_PLAN_MONTHLY,
      amount: 2900, currency: 'GEL', status: 'COMPLETED', completedAt: new Date(),
    },
  });
  const freeUser = await createUser({});
  freeUserId = freeUser.id;
  const adminUser = await createUser({ adminRole: 'SUPER_ADMIN' });
  adminId = adminUser.id;
  headers = bearer(user);
  freeHeaders = bearer(freeUser);
  adminHeaders = bearer(adminUser);
  const app = express();
  app.use('/api/qr-uploads', qrUploadRoutes);
  app.use('/api/admin/qr-uploads', adminQrUploadRoutes);
  app.use('/q', qrFileRoutes);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  const ids = [userId, freeUserId, adminId];
  await prisma.qrUpload.deleteMany({ where: { userId: { in: ids } } });
  await prisma.qrTrafficMonth.deleteMany({ where: { userId: { in: ids } } });
  await prisma.bogPayment.deleteMany({ where: { userId } });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => (uploadImage as jest.Mock).mockClear());

describe('POST /api/qr-uploads/:kind', () => {
  it('requires sign-in', async () => {
    expect((await post('image', PNG, 'a.png', null)).status).toBe(401);
  });

  it('stores a photo under a generated name and answers with the counted short link, never the CDN url', async () => {
    const { status, body } = await post('image', PNG);
    expect(status).toBe(201);
    expect(body.data.url).toMatch(SHORT_LINK);
    expect(body.data.url).not.toContain('cdn.test');
    const row = await prisma.qrUpload.findUniqueOrThrow({ where: { publicId: publicIdOf(body.data.url) } });
    expect(row.url).toMatch(/^https:\/\/cdn\.test\/qr-uploads\/image-\d+-[0-9a-f-]{36}\.png$/);
    // What was stored counts (storage quota, traffic per open), not the larger original.
    expect(row).toMatchObject({ sizeBytes: 123, mimeType: 'image/webp' });
    expect(uploadImage).toHaveBeenCalledWith(expect.objectContaining({ mimetype: 'image/png', folderName: 'qr-uploads' }));
  });

  it.each([
    ['PDF', PDF, 'pdf'],
    ['DOCX', zip('word/document.xml'), 'docx'],
    ['PPTX', zip('ppt/presentation.xml'), 'pptx'],
    ['XLSX', zip('xl/workbook.xml'), 'xlsx'],
  ])('accepts a %s document', async (_n, bytes, ext) => {
    const { status, body } = await post('document', bytes);
    expect(status).toBe(201);
    expect((await prisma.qrUpload.findUniqueOrThrow({ where: { publicId: publicIdOf(body.data.url) } })).url).toMatch(new RegExp(`\\.${ext}$`));
  });

  it('accepts MP4 and MOV videos on a plan', async () => {
    for (const [bytes, ext] of [[MP4, 'mp4'], [MOV, 'mov']] as const) {
      const { body } = await post('video', bytes);
      expect((await prisma.qrUpload.findUniqueOrThrow({ where: { publicId: publicIdOf(body.data.url) } })).url).toMatch(new RegExp(`\\.${ext}$`));
    }
  });

  it('rejects a file whose bytes do not match the tab, whatever its name says', async () => {
    expect((await post('document', PNG, 'report.pdf')).status).toBe(400);
    expect((await post('image', PDF, 'photo.png')).status).toBe(400);
    expect((await post('video', zip('word/document.xml'), 'clip.mp4')).status).toBe(400);
    expect((await post('document', zip('other/file.xml'))).status).toBe(400);
    expect((await post('document', zip('word/vbaProject.bin'))).status).toBe(400);
    expect((await post('image', FAKE_PNG)).status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('rejects an oversized document with 413 and an unknown kind with 404', async () => {
    expect((await post('document', Buffer.concat([PDF, Buffer.alloc(26 * MB)]))).status).toBe(413);
    expect((await post('script', PDF)).status).toBe(404);
  });
});

describe('free tier (no active plan) during the promo', () => {
  promo(true);
  beforeEach(() => prisma.qrUpload.deleteMany({ where: { userId: freeUserId } }));

  it('cannot upload a video at all (402, nothing stored)', async () => {
    const res = await post('video', MP4, 'clip.mp4', freeHeaders);
    expect(res.status).toBe(402);
    expect(res.body.code).toBe('PLAN_REQUIRED');
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('allows photos and documents up to 10 MB each', async () => {
    expect((await post('document', PDF, 'a.pdf', freeHeaders)).status).toBe(201);
    const big = await post('document', Buffer.concat([PDF, Buffer.alloc(11 * MB)]), 'a.pdf', freeHeaders);
    expect(big.status).toBe(413);
    expect(big.body.message).toBe('The file exceeds 10 MB.');
  });

  it('stops at 20 MB stored', async () => {
    await prisma.qrUpload.create({ data: { userId: freeUserId, kind: 'document', mimeType: 'application/pdf', sizeBytes: QR_TIER_LIMITS.free.quotaBytes - 10, sha256: 'c'.repeat(64), url: 'https://cdn.test/qr-uploads/old.pdf' } });
    const full = await post('document', PDF, 'a.pdf', freeHeaders);
    expect(full.status).toBe(413);
    expect(full.body).toMatchObject({ code: 'STORAGE_LIMIT', message: expect.stringContaining('20 MB') });
  });
});

describe('free tier after the promo: only link codes stay free', () => {
  promo(false);
  beforeEach(() => prisma.qrUpload.deleteMany({ where: { userId: { in: [freeUserId, userId] } } }));

  it('refuses a photo, a document and a video with 402 PLAN_REQUIRED before reading them, and stores nothing', async () => {
    for (const [kind, bytes, name] of [['image', PNG, 'a.png'], ['document', PDF, 'a.pdf'], ['video', MP4, 'clip.mp4']] as const) {
      const res = await post(kind, bytes, name, freeHeaders);
      expect(res.status).toBe(402);
      expect(res.body.code).toBe('PLAN_REQUIRED');
    }
    expect(uploadImage).not.toHaveBeenCalled();
    expect(await prisma.qrUpload.count({ where: { userId: freeUserId } })).toBe(0);
  });

  it('a plan account still uploads (the lock is the free tier\'s only)', async () => {
    expect((await post('image', PNG, 'a.png')).status).toBe(201);
  });

  it('a file uploaded during the promo keeps being served by its short link', async () => {
    resetQrOpenDedupe();
    const row = await prisma.qrUpload.create({ data: { userId: freeUserId, kind: 'image', mimeType: 'image/png', sizeBytes: 500, sha256: 'b'.repeat(64), url: 'https://cdn.test/qr-uploads/promo.png', publicId: 'PromoOld01' } });
    expect((await open(row.publicId!)).status).toBe(302);
  });
});

describe('records, quota and takedown', () => {
  beforeEach(() => prisma.qrUpload.deleteMany({ where: { userId } }));

  it('records each upload with size, sha256 and a short-link id', async () => {
    const { body } = await post('document', PDF);
    const rows = await prisma.qrUpload.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'document', mimeType: 'application/pdf', sizeBytes: PDF.length, publicId: publicIdOf(body.data.url) });
    expect(rows[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses an upload that would pass the plan quota (200 MB), and taking a file down frees the space', async () => {
    await prisma.qrUpload.create({ data: { userId, kind: 'video', mimeType: 'video/mp4', sizeBytes: QR_TIER_LIMITS.plan.quotaBytes - 10, sha256: 'a'.repeat(64), url: 'https://cdn.test/qr-uploads/old.mp4' } });
    const full = await post('document', PDF);
    expect(full.status).toBe(413);
    expect(full.body.message).toMatch(/Storage limit reached \(200 MB/);
    expect(uploadImage).not.toHaveBeenCalled();

    const old = await prisma.qrUpload.findFirstOrThrow({ where: { userId } });
    const del = await fetch(`${base}/api/admin/qr-uploads/${old.id}`, { method: 'DELETE', headers: adminHeaders });
    expect(del.status).toBe(200);
    expect(deleteManagedImage).toHaveBeenCalledWith('https://cdn.test/qr-uploads/old.mp4');
    expect((await post('document', PDF)).status).toBe(201);
  });

  it('stops at the daily limit (QR_DAILY_UPLOAD_LIMIT, default 50), counting taken-down files, and the limit is env configurable', async () => {
    const old = process.env.QR_DAILY_UPLOAD_LIMIT;
    try {
      delete process.env.QR_DAILY_UPLOAD_LIMIT;
      expect(qrDailyUploadLimit()).toBe(50);
      process.env.QR_DAILY_UPLOAD_LIMIT = 'junk';
      expect(qrDailyUploadLimit()).toBe(50);
      process.env.QR_DAILY_UPLOAD_LIMIT = '2';
      expect(qrDailyUploadLimit()).toBe(2);

      expect((await post('document', PDF)).status).toBe(201);
      const second = await post('document', PDF);
      expect(second.status).toBe(201);
      const blocked = await post('document', PDF);
      expect(blocked.status).toBe(429);
      expect(blocked.body.message).toBe('Daily upload limit reached. Please try again tomorrow.');

      // Taking a file down frees storage but not the daily count.
      const row = await prisma.qrUpload.findFirstOrThrow({ where: { userId } });
      await fetch(`${base}/api/admin/qr-uploads/${row.id}`, { method: 'DELETE', headers: adminHeaders });
      expect((await post('document', PDF)).status).toBe(429);

      // Uploads older than 24 h no longer count.
      await prisma.qrUpload.updateMany({ where: { userId }, data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
      expect((await post('document', PDF)).status).toBe(201);
    } finally {
      if (old === undefined) delete process.env.QR_DAILY_UPLOAD_LIMIT; else process.env.QR_DAILY_UPLOAD_LIMIT = old;
    }
  });

  it('keeps takedown and the list admin-only', async () => {
    const row = await prisma.qrUpload.create({ data: { userId, kind: 'image', mimeType: 'image/png', sizeBytes: 1, sha256: 'b'.repeat(64), url: 'https://cdn.test/x.png' } });
    expect((await fetch(`${base}/api/admin/qr-uploads/${row.id}`, { method: 'DELETE', headers })).status).toBe(403);
    expect((await fetch(`${base}/api/admin/qr-uploads`, { headers })).status).toBe(403);
    const list = await fetch(`${base}/api/admin/qr-uploads?userId=${userId}`, { headers: adminHeaders });
    expect(((await list.json()) as any).data).toHaveLength(1);
    expect((await fetch(`${base}/api/admin/qr-uploads/does-not-exist`, { method: 'DELETE', headers: adminHeaders })).status).toBe(404);
  });
});

describe('GET /q/:publicId (counted short link)', () => {
  beforeEach(async () => {
    resetQrOpenDedupe();
    await prisma.qrTrafficMonth.deleteMany({ where: { userId: { in: [userId, freeUserId, adminId] } } });
  });

  it('answers 404 for an unknown or malformed id', async () => {
    expect((await open('AAAAAAAAAA')).status).toBe(404);
    expect((await open('../etc')).status).toBe(404);
  });

  it('redirects to the CDN file, counts its size once per visitor, and does not count HEAD', async () => {
    const { body } = await post('document', PDF);
    const id = publicIdOf(body.data.url);
    expect((await open(id, 'HEAD')).status).toBe(302);
    expect(await trafficOf(userId)).toBe(0);

    const res = await open(id);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/^https:\/\/cdn\.test\/qr-uploads\/document-/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await trafficOf(userId)).toBe(PDF.length);

    expect((await open(id)).status).toBe(302); // same visitor within 10 minutes
    expect(await trafficOf(userId)).toBe(PDF.length);
  });

  it('stops at the tier\'s monthly cap (free 2 GB) with a 429 page, and serves again next month', async () => {
    const row = await prisma.qrUpload.create({ data: { userId: freeUserId, kind: 'document', mimeType: 'application/pdf', sizeBytes: 1000, sha256: 'd'.repeat(64), url: 'https://cdn.test/qr-uploads/f.pdf', publicId: 'FreeCap001' } });
    await prisma.qrTrafficMonth.create({ data: { userId: freeUserId, month: monthKey(), bytes: BigInt(QR_TIER_LIMITS.free.trafficBytesPerMonth!) } });
    const res = await open(row.publicId!);
    expect(res.status).toBe(429);
    expect(await res.text()).toContain('ტრაფიკის ლიმიტი');
    expect(await trafficOf(freeUserId)).toBe(QR_TIER_LIMITS.free.trafficBytesPerMonth);

    await prisma.qrTrafficMonth.updateMany({ where: { userId: freeUserId }, data: { month: '2000-01' } });
    expect((await open(row.publicId!)).status).toBe(302);
  });

  it('the plan cap is 20 GB: the same usage that blocks a free account still serves a plan account', async () => {
    const row = await prisma.qrUpload.create({ data: { userId, kind: 'document', mimeType: 'application/pdf', sizeBytes: 1000, sha256: 'e'.repeat(64), url: 'https://cdn.test/qr-uploads/p.pdf', publicId: 'PlanCap001' } });
    await prisma.qrTrafficMonth.create({ data: { userId, month: monthKey(), bytes: BigInt(QR_TIER_LIMITS.free.trafficBytesPerMonth!) } });
    expect((await open(row.publicId!)).status).toBe(302);
    await prisma.qrTrafficMonth.update({ where: { userId_month: { userId, month: monthKey() } }, data: { bytes: BigInt(QR_TIER_LIMITS.plan.trafficBytesPerMonth!) } });
    resetQrOpenDedupe();
    expect((await open(row.publicId!)).status).toBe(429);
  });

  it('admins are counted but never capped, and a taken-down file answers 404', async () => {
    const row = await prisma.qrUpload.create({ data: { userId: adminId, kind: 'image', mimeType: 'image/png', sizeBytes: 500, sha256: 'f'.repeat(64), url: 'https://cdn.test/qr-uploads/a.png', publicId: 'AdminCap01' } });
    await prisma.qrTrafficMonth.create({ data: { userId: adminId, month: monthKey(), bytes: BigInt(100) * BigInt(1024 ** 3) } });
    expect((await open(row.publicId!)).status).toBe(302);
    expect(await trafficOf(adminId)).toBe(100 * 1024 ** 3 + 500);

    await fetch(`${base}/api/admin/qr-uploads/${row.id}`, { method: 'DELETE', headers: adminHeaders });
    expect((await open(row.publicId!)).status).toBe(404);
  });
});

describe('visitorKey', () => {
  it('drops a port so every new connection from one client stays one visitor', () => {
    expect(visitorKey('203.0.113.7:51234')).toBe('203.0.113.7');
    expect(visitorKey('203.0.113.7')).toBe('203.0.113.7');
    expect(visitorKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(visitorKey('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(visitorKey('2001:db8::1')).toBe('2001:db8::1');
    expect(visitorKey(undefined)).toBe('unknown');
  });
});
