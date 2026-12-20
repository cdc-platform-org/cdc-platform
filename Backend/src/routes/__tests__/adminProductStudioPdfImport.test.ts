// PDF import endpoints of the Pattern Studio (/api/admin/product-studio/patterns/pdf/...): admin-only, validated
// multipart input, page inspection, ZIP download with/without the adhesive guide, and PENDING publish.
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';

jest.mock('../../lib/prisma', () => ({ prisma: { user: { findUnique: jest.fn() }, productAgentRun: { create: jest.fn() }, digitalProduct: { findUnique: jest.fn(), update: jest.fn() } } }));
jest.mock('../../services/account/auditLogService', () => ({ logAdminAction: jest.fn() }));
jest.mock('../../services/productAgent/publish', () => ({ publishDraft: jest.fn(async () => 'product-1') }));
jest.mock('../../services/sewingPattern/analyze', () => ({ analyzeGarmentPhoto: jest.fn(), normalizeAnalysis: jest.fn() }));
jest.mock('../../services/marketplace/productFileDelivery', () => ({ resolveProductFileDeliveryUrl: jest.fn() }));
// The PDF → PNG rasteriser needs ESM flags jest does not set (see sewingPattern/__tests__/kit.test.ts).
jest.mock('../../services/productAgent/files', () => ({
  renderPdfPages: async (_pdf: Buffer, count: number) => {
    const png = await require('sharp')({ create: { width: 800, height: 600, channels: 3, background: '#5b4bdb' } }).png().toBuffer();
    return Array.from({ length: count }, () => png);
  },
}));

import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { logAdminAction } from '../../services/account/auditLogService';
import { publishDraft } from '../../services/productAgent/publish';
import router from '../admin/adminProductStudio';

const db = prisma as any;
const token = jwt.sign({ userId: 'admin', email: 'admin@example.test', role: 'SuperAdmin' }, JWT_SECRET);
let server: Server;
let base: string;
let a3: Buffer;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/product-studio', router);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/product-studio/patterns/pdf`;
  const doc = await PDFDocument.create();
  const page = doc.addPage([(297 * 72) / 25.4, (420 * 72) / 25.4]);
  page.drawRectangle({ x: 20, y: 20, width: 760, height: 1100, borderWidth: 1 });
  a3 = Buffer.from(await doc.save());
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  jest.clearAllMocks();
  db.user.findUnique.mockResolvedValue({ adminRole: 'SUPER_ADMIN', isBanned: false, deletionRequestedAt: null });
  db.productAgentRun.create.mockResolvedValue({});
});

function form(files: Array<[string, Buffer, string?]>, fields: Record<string, string> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  for (const [name, buf, type] of files) f.append('pdfs', new Blob([new Uint8Array(buf)], { type: type ?? 'application/pdf' }), name);
  return f;
}
const post = (path: string, body: FormData, authenticated = true) => fetch(`${base}/${path}`, { method: 'POST', headers: authenticated ? { Authorization: `Bearer ${token}` } : {}, body });

describe('PDF import routes', () => {
  it('rejects unauthenticated callers and non-admins', async () => {
    expect((await post('inspect', form([['a3.pdf', a3]]), false)).status).toBe(401);
    db.user.findUnique.mockResolvedValue({ adminRole: null, isBanned: false, deletionRequestedAt: null });
    expect((await post('inspect', form([['a3.pdf', a3]]))).status).toBe(403);
  });

  it('400 without files, for a non-PDF upload and for invalid fields', async () => {
    expect((await post('inspect', form([]))).status).toBe(400);
    const notPdf = await post('inspect', form([['photo.png', Buffer.from('not a pdf'), 'image/png']]));
    expect(notPdf.status).toBe(400);
    const fake = await post('inspect', form([['fake.pdf', Buffer.from('hello')]]));
    expect(fake.status).toBe(400);
    expect(((await fake.json()) as { message: string }).message).toMatch(/not a PDF/);
    const badMargin = await post('inspect', form([['a3.pdf', a3]], { margin: '2' }));
    expect(badMargin.status).toBe(400);
    // The panel shows `message`; without it the admin only saw a generic "could not read the PDF".
    expect(((await badMargin.json()) as { message: string }).message).toMatch(/^Invalid settings — margin:/);
    expect((await post('kit', form([['a3.pdf', a3]], { attribution: '{"creator": 5}' }))).status).toBe(400);
  });

  it('inspect reports pages, exact mm sizes and the A4 totals', async () => {
    const res = await post('inspect', form([['a3.pdf', a3]], { margin: '10', overlap: '10' }));
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: any };
    expect(data.files).toEqual([{ name: 'a3.pdf', bytes: a3.length, pages: 1 }]);
    expect(data.sheets[0]).toMatchObject({ mode: 'tiled', cols: 2, rows: 2, tiles: 4, firstPage: 2 });
    expect(data.sheets[0].wMm).toBeCloseTo(297, 3);
    expect(data.sheets[0].hMm).toBeCloseTo(420, 3);
    expect(data).toMatchObject({ tilePages: 4, mapPages: 1, totalPages: 6 });
  });

  it('keeps UTF-8 (Georgian) file names and upper-case .PDF; an encrypted file is a 400 naming it', async () => {
    const ok = await post('inspect', form([['1. ქართული თარგი.PDF', a3, '']]));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { data: { files: Array<{ name: string }> } }).data.files[0].name).toBe('1. ქართული თარგი.PDF');
    const doc = await PDFDocument.load(a3);
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: 'Standard', V: 2, R: 3 });
    const enc = await post('inspect', form([['2. დახურული.pdf', Buffer.from(await doc.save())]]));
    expect(enc.status).toBe(400);
    expect(((await enc.json()) as { message: string }).message).toMatch(/^"2\. დახურული\.pdf" is encrypted/);
  });

  it('kit returns the ZIP; the adhesive guide is inside only when adhesiveZones is true', async () => {
    const plain = await post('kit', form([['a3.pdf', a3]], { title: 'Wrap Dress', garment: 'dress' }));
    expect(plain.status).toBe(200);
    expect(plain.headers.get('content-type')).toMatch(/zip/);
    const names = Object.keys((await JSZip.loadAsync(Buffer.from(await plain.arrayBuffer()))).files);
    expect(names.some((n) => n.endsWith('_A4-home-print.pdf'))).toBe(true);
    expect(names.some((n) => n.endsWith('_A4-adhesive-guide.pdf'))).toBe(false);
    const withGuide = await post('kit', form([['a3.pdf', a3]], { adhesiveZones: 'true', attribution: JSON.stringify({ creator: 'Ana' }) }));
    expect(withGuide.status).toBe(200);
    const names2 = Object.keys((await JSZip.loadAsync(Buffer.from(await withGuide.arrayBuffer()))).files);
    expect(names2.some((n) => n.endsWith('_A4-adhesive-guide.pdf'))).toBe(true);
  }, 120_000);

  it('publish creates a PENDING product draft, a run row and an audit entry', async () => {
    const res = await post('publish', form([['a3.pdf', a3]], { title: 'Wrap Dress', garment: 'other' }));
    expect(res.status).toBe(201);
    expect(((await res.json()) as { data: unknown }).data).toEqual({ productId: 'product-1', a4Pages: 4, totalPages: 6 });
    const draft = (publishDraft as jest.Mock).mock.calls[0][0];
    expect(draft.category).toBe('SEWING_PATTERN');
    expect(draft.files).toHaveLength(3);
    expect(db.productAgentRun.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ productId: 'product-1', category: 'SEWING_PATTERN' }) }));
    expect(logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'PATTERN_STUDIO_PDF_PUBLISHED', targetId: 'product-1' }));
  }, 120_000);
});
