// Access-PDF generator for any marketplace: one page per product + platform,
// unlock defaults (Etsy order+email, others link only), free-form order refs
// off Etsy (strict CSV stays Etsy-only), English-only fields, PDF wording,
// download counter.
import { PDFDocument, PDFName, PDFArray, PDFDict } from 'pdf-lib';
import { buildPlatformPdf, ensurePlatformPage, listPlatformPages, PlatformError, regeneratePlatformToken, updatePlatformPage } from '../platformAccess';
import { countDownload, findPortal } from '../portal';
import { unlockPage } from '../../marketplace/etsyAccessService';
import { normalizeOrderRef, platformLabel } from '../platforms';
import * as accessPdf from '../accessPdf';

type Row = Record<string, any>;
const db: { pages: Row[]; claims: Row[]; orders: Row[]; products: Row[] } = { pages: [], claims: [], orders: [], products: [] };
const ci = (a?: string | null, b?: any) => (typeof b === 'object' && b?.equals ? (a ?? '').toLowerCase() === b.equals.toLowerCase() : a === b);
function matches(p: Row, where: Row): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (k === 'OR') return (v as Row[]).some((w) => matches(p, w));
    if (k === 'platformName') return ci(p.platformName, v);
    return (p[k] ?? null) === v;
  });
}
jest.mock('../../../lib/prisma', () => ({
  prisma: {
    etsyAccessPage: {
      findFirst: jest.fn(async ({ where }: any) => db.pages.find((p) => matches(p, where)) ?? null),
      findMany: jest.fn(async ({ where }: any) => db.pages.filter((p) => matches(p, where))),
      findUnique: jest.fn(async ({ where }: any) => db.pages.find((p) => (where.id ? p.id === where.id : where.slug ? p.slug === where.slug : p.studioTokenHash === where.studioTokenHash)) ?? null),
      create: jest.fn(async ({ data }: any) => {
        const row = { id: `page${db.pages.length + 1}`, isActive: true, maxDevicesPerOrder: 3, requireImportedOrder: false, requireOrderUnlock: true, platform: null, platformName: null, thankYouLine: null, downloadCount: 0, createdAt: new Date(), ...data };
        db.pages.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const p = db.pages.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries(data)) p[k] = (v as any)?.increment ? p[k] + (v as any).increment : v;
        return p;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const p = db.pages.find((x) => x.id === where.id && x.kind === where.kind);
        if (p) Object.assign(p, data);
        return { count: p ? 1 : 0 };
      }),
    },
    etsyAccessClaim: {
      count: jest.fn(async ({ where }: any) => db.claims.filter((c) => c.pageId === where.pageId && c.orderNumber === where.orderNumber && !c.revoked).length),
      create: jest.fn(async ({ data }: any) => (db.claims.push({ revoked: false, ...data }), data)),
      findMany: jest.fn(async ({ where }: any) => [...new Set(db.claims.filter((c) => c.pageId === where.pageId).map((c) => c.orderNumber))].map((orderNumber) => ({ orderNumber }))),
    },
    etsyOrder: { findUnique: jest.fn(async ({ where }: any) => db.orders.find((o) => o.orderNumber === where.orderNumber) ?? null) },
    digitalProduct: { findUnique: jest.fn(async ({ where }: any) => db.products.find((p) => p.id === where.id) ?? null) },
  },
}));

const noFetch = (async () => ({ ok: false })) as unknown as typeof fetch;
const P = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  db.pages = [];
  db.claims = [];
  db.orders = [];
  db.products = [
    { id: P, title: 'ზამთარი', titleEn: 'Cozy Winter Wall Art Set', imageUrl: '', etsyAssets: null, fileUrl: 'cdcblob://a.png', fileName: 'a.png', additionalFiles: [] },
  ];
});

describe('access pages per platform', () => {
  it('one page per product + platform; Etsy = order+email, others = link only', async () => {
    const etsy = await ensurePlatformPage({ productId: P, platform: 'ETSY' });
    const gum = await ensurePlatformPage({ productId: P, platform: 'GUMROAD' });
    const gum2 = await ensurePlatformPage({ productId: P, platform: 'GUMROAD' });
    expect(gum2.id).toBe(gum.id);
    expect(etsy.id).not.toBe(gum.id);
    expect(etsy.requireOrderUnlock).toBe(true);
    expect(gum.requireOrderUnlock).toBe(false);
    const list = await listPlatformPages(P);
    expect(list.map((p) => p.platformLabel)).toEqual(['Etsy', 'Gumroad']);
    expect(list[1].url).toMatch(/\/en\/studio-download\/[A-Za-z0-9_-]{43}$/);
    expect(list[0].url).not.toBe(list[1].url);
  });

  it('OTHER needs a name; names are separate pages (case-insensitive)', async () => {
    await expect(ensurePlatformPage({ productId: P, platform: 'OTHER' })).rejects.toThrow(PlatformError);
    const a = await ensurePlatformPage({ productId: P, platform: 'OTHER', platformName: 'My Site' });
    const b = await ensurePlatformPage({ productId: P, platform: 'OTHER', platformName: 'my site' });
    const c = await ensurePlatformPage({ productId: P, platform: 'OTHER', platformName: 'Amazon' });
    expect(b.id).toBe(a.id);
    expect(c.id).not.toBe(a.id);
    expect(platformLabel(c)).toBe('Amazon');
    await expect(ensurePlatformPage({ productId: P, platform: 'OTHER', platformName: 'ჩემი საიტი' })).rejects.toThrow(/English/);
  });

  it('regenerate / revoke one platform without touching the others', async () => {
    const etsy = await ensurePlatformPage({ productId: P, platform: 'ETSY' });
    const gum = await ensurePlatformPage({ productId: P, platform: 'GUMROAD' });
    const before = (await listPlatformPages(P)).map((p) => p.url);
    const regenerated = await regeneratePlatformToken(gum.id);
    expect(regenerated.url).not.toBe(before[1]);
    expect((await listPlatformPages(P))[0].url).toBe(before[0]);
    await updatePlatformPage(etsy.id, { isActive: false });
    const oldGumToken = before[1]!.split('/').pop()!;
    expect(await findPortal(oldGumToken)).toBeNull();
    expect(await findPortal(regenerated.url!.split('/').pop()!)).not.toBeNull();
    await expect(updatePlatformPage(gum.id, { thankYouLine: 'მადლობა' })).rejects.toThrow(/English/);
  });
});

describe('unlock', () => {
  it('free-form order reference off Etsy; Etsy stays digits-only and CSV-strict', async () => {
    const gum = await ensurePlatformPage({ productId: P, platform: 'GUMROAD' });
    await updatePlatformPage(gum.id, { requireOrderUnlock: true });
    db.pages.find((p) => p.id === gum.id)!.requireImportedOrder = true; // ignored off Etsy
    await expect(unlockPage({ slug: (gum as Row).slug as string, orderNumber: 'gr-AB12#9', email: 'a@b.co' })).resolves.toHaveProperty('token');
    expect(db.claims[0].orderNumber).toBe('GR-AB12#9');

    const etsy = await ensurePlatformPage({ productId: P, platform: 'ETSY' });
    await expect(unlockPage({ slug: (etsy as Row).slug as string, orderNumber: 'gr-AB12#9', email: 'a@b.co' })).rejects.toMatchObject({ code: 'INVALID_ORDER' });
    db.pages.find((p) => p.id === etsy.id)!.requireImportedOrder = true;
    await expect(unlockPage({ slug: (etsy as Row).slug as string, orderNumber: '1234567890', email: 'a@b.co' })).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
  });

  it('normalizeOrderRef', () => {
    expect(normalizeOrderRef(' ab 12 ')).toBe('AB12');
    expect(normalizeOrderRef('x')).toBeNull();
    expect(normalizeOrderRef('<script>')).toBeNull();
  });
});

describe('PDF + downloads', () => {
  it('builds the PDF with the platform name, thank-you line and link-only wording', async () => {
    const spy = jest.spyOn(accessPdf, 'buildAccessPdf');
    const gum = await ensurePlatformPage({ productId: P, platform: 'CREATIVE_MARKET' });
    await updatePlatformPage(gum.id, { thankYouLine: 'We hope these prints make your home feel cozy.' });
    const pdf = await buildPlatformPdf(gum.id, { fetchImpl: noFetch });
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ platformName: 'Creative Market', unlock: 'link', thankYouLine: 'We hope these prints make your home feel cozy.', fileCount: 1 }));
    const doc = await PDFDocument.load(pdf);
    const link = doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray).lookup(0, PDFDict);
    const page = (await listPlatformPages(P))[0];
    expect(link.lookup(PDFName.of('A'), PDFDict).lookup(PDFName.of('URI'))?.toString()).toContain(page.url!.split('/').pop());
    await updatePlatformPage(gum.id, { isActive: false });
    await expect(buildPlatformPdf(gum.id, { fetchImpl: noFetch })).rejects.toThrow(/switched off/);
  });

  it('counts downloads per page', async () => {
    const gum = await ensurePlatformPage({ productId: P, platform: 'PAYHIP' });
    await countDownload(gum.id);
    await countDownload(gum.id);
    expect((await listPlatformPages(P))[0].downloadCount).toBe(2);
  });
});
