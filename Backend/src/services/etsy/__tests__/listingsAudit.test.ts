// Etsy listings audit + access-PDF backfill: matching, the 5-file plan,
// dry-run never writes to Etsy, ACTIVE needs confirmation, removal only of
// the file the admin named, manual link remembered.
import { attachAccessPdf, auditEtsyListings, planAccessPdfAttach, suggestProduct, AttachError } from '../listingsAudit';
import { etsyRequest } from '../client';

type Row = Record<string, any>;
const db: { products: Row[]; pages: Row[] } = { products: [], pages: [] };
jest.mock('../../../lib/prisma', () => ({
  prisma: {
    digitalProduct: {
      findMany: jest.fn(async () => db.products),
      findFirst: jest.fn(async ({ where }: any) => db.products.find((p) => p.etsyListingId === where.etsyListingId) ?? null),
      findUnique: jest.fn(async ({ where }: any) => db.products.find((p) => p.id === where.id) ?? null),
    },
    etsyAccessPage: {
      findMany: jest.fn(async () => db.pages.filter((p) => p.studioEtsyListingId)),
      findFirst: jest.fn(async ({ where }: any) => db.pages.find((p) => (where.studioEtsyListingId ? p.studioEtsyListingId === where.studioEtsyListingId : p.studioProductId === where.studioProductId)) ?? null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.pages.find((p) => p.id === where.id)!, data)),
    },
  },
}));
jest.mock('../client', () => ({ etsyRequest: jest.fn() }));
jest.mock('../portal', () => ({
  ensureStudioPortal: jest.fn(async (p: { id: string }) => {
    let page = db.pages.find((x) => x.studioProductId === p.id);
    if (!page) db.pages.push((page = { id: `page-${p.id}`, studioProductId: p.id, isActive: true, studioTokenEnc: 'enc' }));
    return { pageId: page.id, token: 'tok', url: `https://cdc.org.ge/en/studio-download/tok-${p.id}` };
  }),
  findPortal: jest.fn(async () => ({ studioProductId: 'p1' })),
  portalFiles: jest.fn(async () => [{ index: 0, name: 'a.png', url: 'u', format: 'PNG', bytes: 1048576 }]),
  portalUrl: (t: string) => `https://cdc.org.ge/en/studio-download/${t}`,
}));
jest.mock('../../../utils/secretBox', () => ({ openSecret: () => 'tok' }));
jest.mock('../accessPdf', () => ({ ACCESS_PDF_NAME: 'CDC_Studio_Download_Access.pdf', buildAccessPdf: jest.fn(async () => Buffer.from('%PDF-fake')) }));

const req = jest.mocked(etsyRequest);
const files = (n: number) => Array.from({ length: n }, (_, i) => ({ listing_file_id: 100 + i, filename: `file-${i + 1}.png`, rank: i + 1 }));
const noFetch = (async () => ({ ok: false })) as unknown as typeof fetch;

function etsy(listing: { state: string }, listingFiles: Row[]) {
  req.mockImplementation(async (method: string, path: string) => {
    if (method === 'GET' && /^\/listings\/\d+$/.test(path)) return { listing_id: 1, title: 'Christmas Coloring Book for Kids', ...listing } as never;
    if (method === 'GET' && path.endsWith('/files')) return { results: listingFiles } as never;
    return {} as never;
  });
}
const writes = () => req.mock.calls.filter(([m]) => m !== 'GET');

beforeEach(() => {
  db.products = [
    { id: 'p1', title: 'ქრისტმასი', titleEn: 'Christmas Coloring Book for Kids 20 pages', createdByAgent: true, etsyListingId: '111', imageUrl: '', etsyAssets: null },
    { id: 'p2', title: 'ფოიერვერკი', titleEn: 'Abstract Fireworks Wall Art Poster', createdByAgent: false, etsyListingId: null, imageUrl: '', etsyAssets: null },
  ];
  db.pages = [];
  req.mockReset();
});

describe('planAccessPdfAttach', () => {
  it('adds the PDF when there is room and keeps every file', () => {
    expect(planAccessPdfAttach([{ id: 1, name: 'a.png' }], { hasProduct: true })).toMatchObject({ action: 'add', keep: [1] });
  });
  it('does nothing when the PDF is already there', () => {
    expect(planAccessPdfAttach([{ id: 1, name: 'CDC_Studio_Download_Access.pdf' }], { hasProduct: true }).action).toBe('none');
  });
  it('asks which file to remove at 5 files, never picks one itself', () => {
    const plan = planAccessPdfAttach(files(5).map((f) => ({ id: f.listing_file_id, name: f.filename })), { hasProduct: true });
    expect(plan.action).toBe('needs-removal');
    expect(plan.removable).toHaveLength(5);
  });
  it('needs a product for unmatched listings', () => {
    expect(planAccessPdfAttach([], { hasProduct: false }).action).toBe('needs-product');
  });
});

describe('suggestProduct', () => {
  it('matches by English title words', () => {
    expect(suggestProduct('Wall Art Poster, Abstract Fireworks & Gold', db.products as Array<{ id: string; titleEn: string | null; title: string }>)).toBe('p2');
    expect(suggestProduct('Set of 3 Tropical Botanical Wall Art Prints', [{ id: 'x', title: 't', titleEn: 'Kids Math Worksheets' }])).toBeNull();
  });
});

describe('auditEtsyListings', () => {
  it('reports pipeline / unmatched links, files and the access PDF', async () => {
    req.mockImplementation(async (_m: string, path: string) => {
      if (path.includes('state=active')) return { results: [{ listing_id: 111, title: 'Christmas Coloring Book', state: 'active' }, { listing_id: 222, title: 'Wall Art Poster, Abstract Fireworks', state: 'active' }] } as never;
      if (path.includes('state=draft')) return { results: [] } as never;
      if (path.includes('/111/files')) return { results: [{ listing_file_id: 1, filename: 'book.pdf', size_bytes: 10 }] } as never;
      if (path.includes('/222/files')) return { results: [{ listing_file_id: 2, filename: 'CDC_Studio_Download_Access.pdf' }] } as never;
      return {} as never;
    });
    db.pages.push({ id: 'pg1', studioProductId: 'p1', isActive: true, studioTokenEnc: 'enc' });
    const { rows } = await auditEtsyListings();
    expect(rows[0]).toMatchObject({ listingId: '111', link: 'pipeline', hasAccessPdf: false, portal: { status: 'ok' }, plan: { action: 'add' } });
    expect(rows[1]).toMatchObject({ listingId: '222', link: 'unmatched', suggestedProductId: 'p2', hasAccessPdf: true, plan: { action: 'none' } });
    expect(writes()).toHaveLength(0);
  });
});

describe('attachAccessPdf', () => {
  it('dry-run writes nothing to Etsy', async () => {
    etsy({ state: 'draft' }, files(2));
    const r = await attachAccessPdf({ listingId: '111' }, { fetchImpl: noFetch });
    expect(r).toMatchObject({ applied: false, plan: { action: 'add' }, productId: 'p1' });
    expect(writes()).toHaveLength(0);
  });

  it('apply on a draft uploads the PDF with rank 1 and deletes nothing', async () => {
    etsy({ state: 'draft' }, files(2));
    const r = await attachAccessPdf({ listingId: '111', apply: true }, { fetchImpl: noFetch });
    expect(r.applied).toBe(true);
    expect(writes().map(([m, p]) => `${m} ${p}`)).toEqual(['POST /shops/:shop_id/listings/111/files']);
    const form = (writes()[0][2] as { form: FormData }).form;
    expect(form.get('rank')).toBe('1');
    expect(form.get('name')).toBe('CDC_Studio_Download_Access.pdf');
  });

  it('an ACTIVE listing needs confirmActive', async () => {
    etsy({ state: 'active' }, files(1));
    await expect(attachAccessPdf({ listingId: '111', apply: true }, { fetchImpl: noFetch })).rejects.toThrow(AttachError);
    expect(writes()).toHaveLength(0);
    await attachAccessPdf({ listingId: '111', apply: true, confirmActive: true }, { fetchImpl: noFetch });
    expect(writes()).toHaveLength(1);
  });

  it('5 files: refuses without removeFileId, then removes only the named file', async () => {
    etsy({ state: 'draft' }, files(5));
    await expect(attachAccessPdf({ listingId: '111', apply: true }, { fetchImpl: noFetch })).rejects.toThrow(/choose the file/);
    await expect(attachAccessPdf({ listingId: '111', apply: true, removeFileId: 999 }, { fetchImpl: noFetch })).rejects.toThrow(/not one of/);
    expect(writes()).toHaveLength(0);
    await attachAccessPdf({ listingId: '111', apply: true, removeFileId: 104 }, { fetchImpl: noFetch });
    expect(writes().map(([m, p]) => `${m} ${p}`)).toEqual(['DELETE /shops/:shop_id/listings/111/files/104', 'POST /shops/:shop_id/listings/111/files']);
  });

  it('manual listing: needs the admin pick, then remembers the link', async () => {
    etsy({ state: 'draft' }, files(1));
    await expect(attachAccessPdf({ listingId: '222', apply: true }, { fetchImpl: noFetch })).rejects.toThrow(/Pick the matching/);
    await attachAccessPdf({ listingId: '222', apply: true, productId: 'p2' }, { fetchImpl: noFetch });
    expect(db.pages.find((p) => p.studioProductId === 'p2')?.studioEtsyListingId).toBe('222');
  });

  it('a pipeline listing cannot be re-linked to another product', async () => {
    etsy({ state: 'draft' }, files(1));
    await expect(attachAccessPdf({ listingId: '111', productId: 'p2' }, { fetchImpl: noFetch })).rejects.toThrow(/another store product/);
  });

  it('already attached: apply is a no-op', async () => {
    etsy({ state: 'active' }, [{ listing_file_id: 1, filename: 'CDC_Studio_Download_Access.pdf' }]);
    const r = await attachAccessPdf({ listingId: '111', apply: true, confirmActive: true }, { fetchImpl: noFetch });
    expect(r.applied).toBe(false);
    expect(writes()).toHaveLength(0);
  });
});
