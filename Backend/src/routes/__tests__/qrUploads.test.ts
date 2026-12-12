/**
 * QR file uploads over HTTP (POST /api/qr-uploads/:kind): auth, type decided by the file bytes (not the client name or
 * Content-Type), size caps, generated filenames. Image storage is mocked; nothing here touches Bunny.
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
import { prisma } from '../../lib/prisma';
import adminQrUploadRoutes from '../admin/adminQrUploads';
import { uploadImage, deleteManagedImage } from '../../services/integrations/imageStorage';
import { QR_USER_QUOTA_BYTES, qrDailyUploadLimit } from '../../services/qrUploads/qrUploadRecords';

jest.mock('../../services/integrations/imageStorage', () => ({
  uploadImage: jest.fn(async (p: { folderName: string; filename: string }) => `https://cdn.test/${p.folderName}/${p.filename}`),
  deleteManagedImage: jest.fn(async () => undefined),
}));

let server: Server;
let base: string;
let headers: Record<string, string>;
let adminHeaders: Record<string, string>;
let userId: string;

const zip = (part: string) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), Buffer.from(`[Content_Types].xml${part}`)]);
const FAKE_PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
let PNG: Buffer;
const PDF = Buffer.from('%PDF-1.7\n' + 'x'.repeat(64));
const MOV = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypqt  '), Buffer.alloc(32)]);
const MP4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(32)]);

async function post(kind: string, bytes: Buffer, name = 'файл ../x.bin', auth = true) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }), name);
  const res = await fetch(`${base}/api/qr-uploads/${kind}`, { method: 'POST', headers: auth ? headers : {}, body: form });
  return { status: res.status, body: (await res.json()) as any };
}

beforeAll(async () => {
  PNG = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).png().toBuffer();
  const user = await createUser({});
  userId = user.id;
  const adminUser = await createUser({ adminRole: 'SUPER_ADMIN' });
  adminHeaders = { Authorization: `Bearer ${jwt.sign({ userId: adminUser.id, role: 'Student', email: adminUser.email }, JWT_SECRET, { algorithm: 'HS256' })}` };
  headers = { Authorization: `Bearer ${jwt.sign({ userId: user.id, role: 'Student', email: user.email }, JWT_SECRET, { algorithm: 'HS256' })}` };
  const app = express();
  app.use('/api/qr-uploads', qrUploadRoutes);
  app.use('/api/admin/qr-uploads', adminQrUploadRoutes);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await prisma.qrUpload.deleteMany({ where: { userId } });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => (uploadImage as jest.Mock).mockClear());

describe('POST /api/qr-uploads/:kind', () => {
  it('requires sign-in', async () => {
    expect((await post('image', PNG, 'a.png', false)).status).toBe(401);
  });

  it('stores a photo under a generated name, never the client name', async () => {
    const { status, body } = await post('image', PNG);
    expect(status).toBe(201);
    expect(body.data.url).toMatch(/^https:\/\/cdn\.test\/qr-uploads\/image-\d+-[0-9a-f-]{36}\.png$/);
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
    expect(body.data.url).toMatch(new RegExp(`\\.${ext}$`));
  });

  it('accepts MP4 and MOV videos', async () => {
    expect((await post('video', MP4)).body.data.url).toMatch(/\.mp4$/);
    expect((await post('video', MOV)).body.data.url).toMatch(/\.mov$/);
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
    expect((await post('document', Buffer.concat([PDF, Buffer.alloc(26 * 1024 * 1024)]))).status).toBe(413);
    expect((await post('script', PDF)).status).toBe(404);
  });
});

describe('records, quota and takedown', () => {
  beforeEach(() => prisma.qrUpload.deleteMany({ where: { userId } }));

  it('records each upload with size and sha256', async () => {
    const { body } = await post('document', PDF);
    const rows = await prisma.qrUpload.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'document', mimeType: 'application/pdf', sizeBytes: PDF.length, url: body.data.url });
    expect(rows[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses an upload that would pass the per-account quota, and taking a file down frees the space', async () => {
    await prisma.qrUpload.create({ data: { userId, kind: 'video', mimeType: 'video/mp4', sizeBytes: QR_USER_QUOTA_BYTES - 10, sha256: 'a'.repeat(64), url: 'https://cdn.test/qr-uploads/old.mp4' } });
    const full = await post('document', PDF);
    expect(full.status).toBe(413);
    expect(full.body.message).toMatch(/Storage limit/);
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
