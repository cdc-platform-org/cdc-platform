// English-only Etsy stream: en size guide (no Georgian), guardrail pass/block
// (text, file names, vision), oversized bundle -> access PDF + portal,
// portal token + unlock, uncompressed streaming ZIP, unknown token = 404.
import express from 'express';
import { AddressInfo } from 'net';
import { PassThrough } from 'stream';
import JSZip from 'jszip';
import sharp from 'sharp';
import { PDFDocument, PDFName, PDFDict, PDFArray } from 'pdf-lib';
import { gatewayChat } from '../../aiGateway';
import { assertEnglishOnly, enSizeGuidePdf } from '../../productAgent/formats/etsyAssets';
import { EtsyGuardError, guardFiles, guardImagesVision, guardListingText, pdfHasGeorgian } from '../guard';
import { buildAccessPdf } from '../accessPdf';
import { planEtsyFiles } from '../publisher';
import { ensureStudioPortal, findPortal, portalView, signBundleTicket, verifyBundleTicket } from '../portal';
import { unlockPage } from '../../marketplace/etsyAccessService';
import { streamZip } from '../zipStream';
import { hasGeorgian } from '../../../utils/georgianText';
import studioDownloadRouter from '../../../routes/studioDownload';

type Row = Record<string, any>;
const db: { pages: Row[]; claims: Row[]; orders: Row[]; products: Row[] } = { pages: [], claims: [], orders: [], products: [] };
jest.mock('../../../lib/prisma', () => ({
  prisma: {
    etsyAccessPage: {
      findFirst: jest.fn(async ({ where }: any) => db.pages.find((p) => p.kind === where.kind && p.studioProductId === where.studioProductId) ?? null),
      findUnique: jest.fn(async ({ where }: any) => db.pages.find((p) => (where.slug ? p.slug === where.slug : p.studioTokenHash === where.studioTokenHash)) ?? null),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `page${db.pages.length + 1}`, isActive: true, maxDevicesPerOrder: 3, requireImportedOrder: false, ...data };
        db.pages.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.pages.find((p) => p.id === where.id)!, data)),
    },
    etsyAccessClaim: {
      findUnique: jest.fn(async ({ where }: any) => db.claims.find((c) => c.tokenHash === where.tokenHash) ?? null),
      count: jest.fn(async ({ where }: any) => db.claims.filter((c) => c.pageId === where.pageId && c.orderNumber === where.orderNumber && !c.revoked).length),
      create: jest.fn(async ({ data }: any) => (db.claims.push({ id: `c${db.claims.length + 1}`, revoked: false, ...data }), data)),
      update: jest.fn(async () => ({})),
    },
    etsyOrder: { findUnique: jest.fn(async ({ where }: any) => db.orders.find((o) => o.orderNumber === where.orderNumber) ?? null) },
    digitalProduct: { findUnique: jest.fn(async ({ where }: any) => db.products.find((p) => p.id === where.id) ?? null) },
  },
}));
jest.mock('../../aiGateway', () => ({ gatewayChat: jest.fn() }));
// pdf-parse's worker cannot start under jest; the fake "extracts" the text
// between [[ ]] markers written into the test PDFs below.
jest.mock('pdf-parse', () => ({
  PDFParse: class {
    constructor(private o: { data: Uint8Array }) {}
    async getText() {
      const m = Buffer.from(this.o.data).toString('utf8').match(/\[\[(.*?)\]\]/s);
      return { text: m ? m[1] : '' };
    }
    async destroy() {}
  },
}));
const chat = jest.mocked(gatewayChat);

beforeEach(() => {
  db.pages = [];
  db.claims = [];
  db.orders = [];
  db.products = [
    {
      id: 'p1', titleEn: 'Cozy Winter Set', descriptionEn: 'Three prints.', imageUrl: 'https://cdn/ka.jpg', fileUrl: 'cdcblob://x', fileName: 'x.pdf', additionalFiles: [],
      etsyAssets: { locale: 'en', images: ['https://cdn/en.jpg'], files: [{ url: 'cdcblob://a', name: 'a_2x3_4800x7200px_300dpi.pdf', bytes: 1000, format: 'PDF', widthPx: 4800, heightPx: 7200, dpi: 300 }], texts: [] },
    },
  ];
  chat.mockReset();
});

describe('English size guide + locale rules', () => {
  it('renders the premium "PRINTING & SIZE GUIDE" with zero Georgian', async () => {
    const { pdf, texts } = await enSizeGuidePdf('Cozy Winter Set', [{ format: '2:3 ratio', dimensions: '4800 × 7200 px', usage: 'Matte photo paper' }]);
    expect(texts).toContain('PRINTING & SIZE GUIDE');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(texts.some(hasGeorgian)).toBe(false);
  }, 30_000);

  it('refuses Georgian in anything that goes into an English render', async () => {
    expect(() => assertEnglishOnly(['Winter', 'ზამთარი'], 'slide')).toThrow(/Georgian/);
    await expect(enSizeGuidePdf('ზამთრის ნაკრები', [])).rejects.toThrow(/Georgian/);
  });
});

describe('guardrail', () => {
  const ok = { title: 'Cozy Winter Wall Art', description: 'Digital download.', tags: ['winter art'], fileNames: ['a.png'], texts: ['Cozy Winter'] };

  it('passes clean English and blocks Georgian title, tags or rendered text', () => {
    expect(() => guardListingText(ok)).not.toThrow();
    expect(() => guardListingText({ ...ok, title: 'ზამთარი Wall Art' })).toThrow(EtsyGuardError);
    expect(() => guardListingText({ ...ok, tags: ['winter', 'ზამთარი'] })).toThrow(/ტეგები/);
    expect(() => guardListingText({ ...ok, texts: ['3 დასაბეჭდი ნახატი'] })).toThrow(/სურათებში/);
  });

  it('blocks Georgian file names and PDFs with Georgian text', async () => {
    await expect(guardFiles([{ name: 'ნაკრები.png', buffer: Buffer.from('x') }])).rejects.toThrow(/ფაილის სახელი/);
    await expect(guardFiles([{ name: 'guide.pdf', buffer: Buffer.from('%PDF-1.4 [[PRINTING & SIZE GUIDE]]') }])).resolves.toBeUndefined();
    await expect(guardFiles([{ name: 'book.pdf', buffer: Buffer.from('%PDF-1.4 [[გასაფერადებელი]]') }])).rejects.toThrow(/PDF ფაილში/);
    expect(await pdfHasGeorgian(Buffer.from('[[Winter]]'))).toBe(false);
  }, 30_000);

  it('vision pass on the cover + slides 2–3: blocks non-Latin text, passes Latin', async () => {
    const img = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#fff' } }).png().toBuffer();
    const reply = (v: unknown) => ({ content: JSON.stringify(v), usage: { promptTokens: 1, completionTokens: 1 }, deployment: 'mini', attempts: 1, waitedMs: 0 });
    chat.mockResolvedValue(reply({ nonLatin: false }));
    await expect(guardImagesVision([img, img, img, img])).resolves.toBeUndefined();
    expect(chat).toHaveBeenCalledTimes(3); // cover + slides 2–3 only
    expect(chat.mock.calls[0][0].tier).toBe('mini');
    chat.mockResolvedValueOnce(reply({ nonLatin: true, found: 'Georgian title' }));
    await expect(guardImagesVision([img])).rejects.toThrow(/არალათინური/);
    chat.mockRejectedValueOnce(new Error('timeout'));
    await expect(guardImagesVision([img])).rejects.toThrow(/შემოწმება ვერ მოხერხდა/);
  });
});

describe('oversized bundles -> access PDF', () => {
  const MB = 1024 * 1024;
  it('uploads files directly when they fit Etsy limits, otherwise the portal + small files', () => {
    expect(planEtsyFiles([{ name: 'a', bytes: 2 * MB }, { name: 'b', bytes: 3 * MB }], { alwaysPortal: false })).toEqual({ direct: [0, 1], portal: false });
    const seven = Array.from({ length: 7 }, (_, i) => ({ name: `f${i}`, bytes: (i + 1) * MB }));
    const r = planEtsyFiles(seven, { alwaysPortal: false });
    expect(r.portal).toBe(true);
    expect(r.direct.length).toBeLessThanOrEqual(4); // + the access PDF = max 5
    expect(planEtsyFiles([{ name: 'big', bytes: 25 * MB }], { alwaysPortal: false })).toEqual({ direct: [], portal: true });
    // Default "always portal": access PDF + only the English size guide, whatever the size.
    expect(planEtsyFiles([{ name: 'a.pdf', bytes: MB }, { name: 'Printing-and-Size-Guide.pdf', bytes: MB / 2 }], { alwaysPortal: true })).toEqual({ direct: [1], portal: true });
    expect(planEtsyFiles([{ name: 'a.pdf', bytes: MB }], { alwaysPortal: true })).toEqual({ direct: [], portal: true });
  });

  it('builds an English access PDF with a clickable download button', async () => {
    const url = 'https://cdc.org.ge/en/studio-download/AbCdEf0123456789AbCdEf0123456789AbCdEf01234';
    const pdf = await buildAccessPdf({ title: 'Cozy Winter Set', url, fileCount: 16, totalMb: 240, image: await sharp({ create: { width: 40, height: 30, channels: 3, background: '#88a' } }).png().toBuffer() });
    const doc = await PDFDocument.load(pdf);
    const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
    const link = annots.lookup(0, PDFDict);
    const action = link.lookup(PDFName.of('A'), PDFDict);
    expect(action.lookup(PDFName.of('URI'))?.toString()).toContain('studio-download');
    await expect(buildAccessPdf({ title: 'ზამთარი', url, fileCount: 1, totalMb: 1 })).rejects.toThrow(/English/);
  });
});

describe('portal token + unlock', () => {
  it('creates one portal per product with a hashed token; unknown tokens find nothing', async () => {
    const a = await ensureStudioPortal({ id: 'p1', titleEn: 'Cozy Winter Set', title: 'x' });
    const b = await ensureStudioPortal({ id: 'p1', titleEn: 'Cozy Winter Set', title: 'x' });
    expect(a.url).toBe(b.url);
    expect(a.url).toMatch(/\/en\/studio-download\/[A-Za-z0-9_-]{43}$/);
    expect(db.pages[0].studioTokenHash).not.toBe(a.token);
    expect(db.pages[0]).toMatchObject({ kind: 'STUDIO', requireOrderUnlock: true });
    expect(await findPortal(a.token)).not.toBeNull();
    expect(await findPortal('x'.repeat(43))).toBeNull();
  });

  it('is locked until the Etsy order number + email unlock it; files are then listed', async () => {
    const { token } = await ensureStudioPortal({ id: 'p1', titleEn: 'Cozy Winter Set', title: 'x' });
    const locked = await portalView(token, undefined);
    expect(locked!.view).toMatchObject({ unlocked: false, title: 'Cozy Winter Set', imageUrl: 'https://cdn/en.jpg' });
    expect((locked!.view as Row).files).toBeUndefined();
    const { token: device } = await unlockPage({ slug: db.pages[0].slug, orderNumber: '#3456789012', email: 'Buyer@Example.com' });
    const open = await portalView(token, device);
    expect(open!.view).toMatchObject({ unlocked: true, files: [{ index: 0, name: 'a_2x3_4800x7200px_300dpi.pdf', format: 'PDF', widthPx: 4800, dpi: 300 }] });
    db.pages[0].requireOrderUnlock = false;
    expect((await portalView(token, undefined))!.view.unlocked).toBe(true);
  });

  it('bundle tickets expire and are bound to the page', () => {
    const t = signBundleTicket('page1', 1_000);
    expect(verifyBundleTicket(t, 'page1', 2_000)).toBe(true);
    expect(verifyBundleTicket(t, 'page2', 2_000)).toBe(false);
    expect(verifyBundleTicket(t, 'page1', 1_000 + 11 * 60_000)).toBe(false);
  });

  it('unknown token -> 404 (not 500) with noindex', async () => {
    const app = express().use(express.json()).use('/api/studio-download', studioDownloadRouter);
    const server = app.listen(0);
    try {
      const port = (server.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/studio-download/${'z'.repeat(43)}`);
      expect(res.status).toBe(404);
      expect(res.headers.get('x-robots-tag')).toMatch(/noindex/);
    } finally {
      server.close();
    }
  });
});

it('streams an uncompressed ZIP of the original files', async () => {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c) => chunks.push(c));
  const files = [
    { name: 'a.pdf', data: Buffer.from('%PDF-1.4 original A') },
    { name: 'b.png', data: Buffer.alloc(5000, 7) },
  ];
  await streamZip(out, files.map((f) => ({ name: f.name, open: async () => (async function* () { yield f.data; })() })));
  out.end();
  const zip = await JSZip.loadAsync(Buffer.concat(chunks));
  expect(await zip.file('a.pdf')!.async('string')).toBe('%PDF-1.4 original A');
  expect((await zip.file('b.png')!.async('nodebuffer')).equals(files[1].data)).toBe(true);
  // STORE: the archive is not smaller than the data (no compression).
  expect(Buffer.concat(chunks).length).toBeGreaterThan(5000);
});
