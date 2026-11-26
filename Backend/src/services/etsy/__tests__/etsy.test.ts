// Etsy integration with a mocked Etsy API and an in-memory Prisma fake:
// PKCE (S256), one-time state, token refresh single-flight, 401 refresh,
// 429 Retry-After, file packing at 20 MB, tag/title rules, idempotent
// draft publishing (second run updates the same draft).
import crypto from 'crypto';
import { pkcePair, startEtsyConnect, completeEtsyConnect, getEtsyAccessToken } from '../oauth';
import { etsyRequest } from '../client';
import { packFilesForEtsy, ETSY_MAX_FILE_BYTES } from '../files';
import { etsyTags, sanitizeEtsyTitle, sanitizeEtsyTag, priceForShop, etsyPriceUsd, __resetTaxonomyCache } from '../listing';
import { publishProductToEtsy } from '../publisher';
import { ApiLimiter } from '../../trendIntel/limiter';
import { sealSecret, __resetSecretBoxKey } from '../../../utils/secretBox';
import { writeJson } from '../../productAgent/ai';
import JSZip from 'jszip';

type Row = Record<string, any>;
const db: { states: Row[]; conn: Row | null; products: Row[]; items: Row[] } = { states: [], conn: null, products: [], items: [] };

jest.mock('../../../lib/prisma', () => ({
  prisma: {
    etsyOAuthState: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      create: jest.fn(async ({ data }: any) => (db.states.push({ ...data, createdAt: new Date() }), data)),
      findUnique: jest.fn(async ({ where }: any) => db.states.find((s) => s.state === where.state) ?? null),
      delete: jest.fn(async ({ where }: any) => (db.states = db.states.filter((s) => s.state !== where.state), {})),
    },
    etsyConnection: {
      findFirst: jest.fn(async () => db.conn),
      create: jest.fn(async ({ data }: any) => (db.conn = { id: 'c1', autoPublishOnApprove: false, ...data })),
      update: jest.fn(async ({ data }: any) => (db.conn = { ...db.conn, ...data })),
      deleteMany: jest.fn(async () => ((db.conn = null), { count: 1 })),
    },
    digitalProduct: {
      findUnique: jest.fn(async ({ where }: any) => db.products.find((p) => p.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.products.find((p) => p.id === where.id)!, data)),
    },
    etsyAccessPage: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => ({ id: 'page1', ...data })),
    },
    pipelineItem: {
      findMany: jest.fn(async ({ where }: any) => db.items.filter((i) => i.productId === where.productId)),
      findFirst: jest.fn(async ({ where }: any) => db.items.find((i) => i.productId === where.productId) ?? null),
      update: jest.fn(async ({ where, data }: any) => Object.assign(db.items.find((i) => i.id === where.id)!, data)),
    },
  },
}));
jest.mock('../../productAgent/ai', () => ({ ...jest.requireActual('../../productAgent/ai'), writeJson: jest.fn() }));
// pdf-parse's worker cannot start under jest; test PDFs are fake bytes with no text.
jest.mock('pdf-parse', () => ({ PDFParse: class { async getText() { return { text: '' }; } async destroy() {} } }));
jest.mock('../../marketplace/productFileDelivery', () => ({ resolveProductFileDeliveryUrl: jest.fn(async (u: string) => `https://blob.test/${u.replace('cdcblob://', '')}`) }));

const fastLimiter = () => new ApiLimiter('t', 1000, 1000, Date.now, async () => undefined);

function res(status: number, body: unknown, headers: Record<string, string> = {}) {
  return { ok: status < 400, status, headers: new Headers(headers), json: async () => body, text: async () => (body === undefined ? '' : JSON.stringify(body)), arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer } as unknown as Response;
}

beforeEach(() => {
  db.states = [];
  db.conn = null;
  db.products = [];
  db.items = [];
  process.env.ETSY_API_KEY = 'keystring123';
  delete process.env.ETSY_SHARED_SECRET;
  __resetSecretBoxKey();
  __resetTaxonomyCache();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

const connect = (expiresInMs = 3_600_000) => {
  db.conn = { id: 'c1', etsyUserId: '1', shopId: '555', shopName: 'CDCStudio', currencyCode: 'USD', accessTokenEnc: sealSecret('1.access-old'), refreshTokenEnc: sealSecret('1.refresh-old'), expiresAt: new Date(Date.now() + expiresInMs), scopes: 'x', autoPublishOnApprove: false, alwaysUsePortal: false };
};

describe('OAuth PKCE', () => {
  it('uses an S256 challenge of the verifier', () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(crypto.createHash('sha256').update(verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
  });

  it('builds the etsy.com connect URL with state, scopes and the registered redirect', async () => {
    const { url } = await startEtsyConnect('admin-1');
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://www.etsy.com/oauth/connect');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('scope')).toBe('listings_r listings_w shops_r');
    expect(u.searchParams.get('client_id')).toBe('keystring123');
    expect(u.searchParams.get('redirect_uri')).toMatch(/\/api\/integrations\/etsy\/callback$/);
    expect(db.states).toHaveLength(1);
    expect(db.states[0].codeVerifierEnc).toMatch(/^v1:/); // encrypted at rest
  });

  it('rejects an unknown state and accepts a valid one once', async () => {
    await expect(completeEtsyConnect('code', 'nope', jest.fn() as never)).rejects.toThrow(/state/);
    const { url } = await startEtsyConnect(null);
    const state = new URL(url).searchParams.get('state')!;
    const fetchImpl = jest.fn(async (u: string, init?: RequestInit) => {
      if (u.includes('/oauth/token')) {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('grant_type')).toBe('authorization_code');
        expect(body.get('code_verifier')?.length).toBeGreaterThanOrEqual(43);
        return res(200, { access_token: '7.access', refresh_token: '7.refresh', expires_in: 3600, token_type: 'Bearer' });
      }
      if (u.endsWith('/users/me')) return res(200, { user_id: 7, shop_id: 555 });
      return res(200, { shop_name: 'CDCStudio', currency_code: 'USD' });
    });
    await expect(completeEtsyConnect('code', state, fetchImpl as never)).resolves.toEqual({ shopName: 'CDCStudio' });
    expect(db.conn).toMatchObject({ shopId: '555', shopName: 'CDCStudio', etsyUserId: '7' });
    expect(db.conn!.accessTokenEnc).not.toContain('7.access');
    // The state is one-time.
    await expect(completeEtsyConnect('code', state, fetchImpl as never)).rejects.toThrow(/state/);
  });
});

describe('token refresh', () => {
  it('refreshes near expiry exactly once for parallel callers', async () => {
    connect(30_000); // expires in 30 s -> inside the 2 min margin
    let calls = 0;
    const fetchImpl = jest.fn(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 10));
      return res(200, { access_token: '1.access-new', refresh_token: '1.refresh-new', expires_in: 3600, token_type: 'Bearer' });
    });
    const tokens = await Promise.all([1, 2, 3].map(() => getEtsyAccessToken({ fetchImpl: fetchImpl as never })));
    expect(calls).toBe(1);
    expect(tokens.map((t) => t.token)).toEqual(['1.access-new', '1.access-new', '1.access-new']);
  });

  it('refreshes once on a 401 and retries the call', async () => {
    connect();
    const seen: string[] = [];
    const fetchImpl = jest.fn(async (u: string, init?: RequestInit) => {
      if (u.includes('/oauth/token')) return res(200, { access_token: '1.fresh', refresh_token: '1.r2', expires_in: 3600, token_type: 'Bearer' });
      const auth = (init?.headers as Record<string, string>).Authorization;
      seen.push(auth);
      return auth === 'Bearer 1.fresh' ? res(200, { ok: true }) : res(401, { error: 'invalid_token' });
    });
    await expect(etsyRequest('GET', '/shops/:shop_id', { fetchImpl: fetchImpl as never, limiter: fastLimiter() })).resolves.toEqual({ ok: true });
    expect(seen).toEqual(['Bearer 1.access-old', 'Bearer 1.fresh']);
  });
});

describe('etsyRequest', () => {
  it('honours Retry-After on 429 and fills the shop id', async () => {
    connect();
    const waits: number[] = [];
    const urls: string[] = [];
    const fetchImpl = jest.fn(async (u: string) => {
      urls.push(u);
      return urls.length === 1 ? res(429, { error: 'rate' }, { 'retry-after': '2' }) : res(200, { ok: 1 });
    });
    await etsyRequest('GET', '/shops/:shop_id/listings', { fetchImpl: fetchImpl as never, limiter: fastLimiter(), sleep: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([2000]);
    expect(urls[1]).toBe('https://api.etsy.com/v3/application/shops/555/listings');
  });
});

describe('files, tags, title, price', () => {
  it('packs files into ZIP parts of at most 20 MB, never more than 5', async () => {
    const mb = (n: number, name: string) => ({ name, buffer: crypto.randomBytes(n * 1024 * 1024) }); // random = incompressible
    const one = await packFilesForEtsy([mb(1, 'a.pdf'), mb(2, 'b.pdf')], 'set');
    expect(one.map((p) => p.name)).toEqual(['set.zip']);
    const parts = await packFilesForEtsy([mb(12, 'a.pdf'), mb(12, 'b.pdf'), mb(5, 'c.pdf')], 'big');
    expect(parts).toHaveLength(2);
    expect(parts.map((p) => p.name)).toEqual(['big_part-1-of-2.zip', 'big_part-2-of-2.zip']);
    expect(parts.every((p) => p.buffer.length <= ETSY_MAX_FILE_BYTES)).toBe(true);
    const names = Object.keys((await JSZip.loadAsync(parts[1].buffer)).files);
    expect(names.length).toBeGreaterThan(0);
    await expect(packFilesForEtsy([mb(21, 'huge.pdf')], 'x')).rejects.toThrow(/20 MB/);
    await expect(packFilesForEtsy(Array.from({ length: 6 }, (_, i) => mb(15, `f${i}.pdf`)), 'x')).rejects.toThrow(/5 files/);
  }, 60_000);

  it('sanitizes tags to Etsy rules and caps them at 13', () => {
    expect(sanitizeEtsyTag('Wall Art #Boho!')).toBe('wall art boho');
    const tags = etsyTags(['Wall Art', 'wall art', 'a really long tag over twenty chars', 'x'], Array.from({ length: 20 }, (_, i) => `tag ${i}`));
    expect(tags).toHaveLength(13);
    expect(new Set(tags).size).toBe(13);
    expect(tags.every((t) => t.length >= 2 && t.length <= 20)).toBe(true);
  });

  it('keeps titles within 140 chars with at most one % : &', () => {
    expect(sanitizeEtsyTitle('Tote Print 12 × 12 in (30.48 × 30.48 cm)')).toBe('Tote Print 12 x 12 in (30.48 x 30.48 cm)');
    // Tags stay short search phrases (no cm pairing that would push them past 20 chars).
    expect(sanitizeEtsyTag('8x10 in print')).toBe('8x10 in print');
    expect(sanitizeEtsyTag('12 × 12 in')).toBe('12 x 12 in');
    const t = sanitizeEtsyTitle('Boho Wall Art: Set of 3 & More: 50% & 20% Off — Printable 🎨 ' + 'word '.repeat(40));
    expect(t.length).toBeLessThanOrEqual(140);
    for (const ch of ['%', ':', '&']) expect(t.split(ch).length - 1).toBeLessThanOrEqual(1);
    expect(t).not.toMatch(/🎨/);
  });

  it('prices in USD from the trend range or a category default, never below $2.99', () => {
    // The old bug: 1 ₾ -> $0.37, 9 ₾ -> $3.33.
    expect(etsyPriceUsd({ category: 'STICKER_SHEET', priceTetri: 100 })).toBe(3.99);
    expect(etsyPriceUsd({ category: 'TOTE_PNG', priceTetri: 100 })).toBe(3.99);
    expect(etsyPriceUsd({ category: 'TSHIRT_PNG', priceTetri: 900 })).toBe(3.99);
    expect(etsyPriceUsd({ category: 'PRINTS', priceTetri: 1500 })).toBe(7.99);
    expect(etsyPriceUsd({ category: 'COLORING_BOOK', priceTetri: 100, trendUsd: { min: 6, max: 12 } })).toBe(8.99);
    expect(etsyPriceUsd({ category: 'X', priceTetri: 0, trendUsd: { min: 0.5, max: 1 } })).toBe(2.99);
    expect(priceForShop(7.99, 'USD')).toEqual({ amount: 7.99, currency: 'USD' });
    expect(priceForShop(3.99, 'EUR')).toEqual({ amount: 3.99, currency: 'EUR' });
    expect(priceForShop(2.99, 'EUR').amount).toBeGreaterThanOrEqual(2.75);
  });
});

describe('publishProductToEtsy', () => {
  function etsyFake() {
    const calls: Array<{ method: string; path: string }> = [];
    let nextListing = 900;
    const fetchImpl = jest.fn(async (u: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (!u.startsWith('https://api.etsy.com')) return res(200, undefined); // asset downloads
      const path = u.replace('https://api.etsy.com/v3/application', '');
      calls.push({ method, path });
      if (path === '/seller-taxonomy/nodes') return res(200, { results: [{ id: 66, name: 'Art & Collectibles', children: [{ id: 2078, name: 'Digital Prints' }] }] });
      if (method === 'POST' && path === '/shops/555/listings') return res(201, { listing_id: nextListing++ });
      if (method === 'GET' && /\/(videos|files)$/.test(path)) return res(200, { results: path.endsWith('files') ? [{ listing_file_id: 1 }] : [] });
      return res(200, {});
    });
    return { fetchImpl, calls };
  }

  beforeEach(() => {
    connect();
    jest.mocked(writeJson).mockResolvedValue({ title: 'Cozy Winter Wall Art Set of 3 Printable', description: 'A cozy set of three winter prints for your home. Digital download with five ratios.', tags: ['winter print', 'cozy decor'] });
    db.products.push({
      id: 'p1', title: 'ზამთარი', titleEn: 'Cozy Winter Set', description: 'd', descriptionEn: 'd en', category: 'wall-art', price: 1500,
      imageUrl: 'https://cdn.test/cover-ka.jpg', previewImages: ['https://cdn.test/1.jpg'], previewVideoUrl: null, previewVideoPortraitUrl: 'https://cdn.test/v-ka.mp4',
      fileUrl: 'cdcblob://product-file-1', fileName: 'set.pdf', additionalFiles: [], etsyListingId: null,
      // English-only Etsy set (formats/etsyAssets.ts) — the only thing that may be uploaded.
      etsyAssets: { locale: 'en', images: ['https://cdn.test/en-cover.jpg', 'https://cdn.test/en-2.jpg', 'https://cdn.test/en-3.jpg'], files: [{ url: 'cdcblob://product-file-en', name: 'cozy-winter_2x3.png', bytes: 3 }], texts: ['Cozy Winter Set'], videoUrl: 'https://cdn.test/v-en.mp4' },
    });
    db.items.push({ id: 'i1', productId: 'p1', category: 'PRINTS', steps: {}, etsyStatus: 'NOT_ENABLED', job: { plan: { trend: { tags: ['wabi sabi art'] } } } });
  });

  it('creates a DRAFT download listing, uploads images (cover first), video and files, and marks the item DONE', async () => {
    const { fetchImpl, calls } = etsyFake();
    const r = await publishProductToEtsy('p1', { fetchImpl: fetchImpl as never, skipVision: true });
    expect(r).toMatchObject({ listingId: '900', images: 3, video: 'uploaded', files: 1, editUrl: 'https://www.etsy.com/your/shops/me/listing-editor/edit/900' });
    const create = fetchImpl.mock.calls.find((c) => (c[1] as RequestInit)?.method === 'POST' && String(c[0]).endsWith('/shops/555/listings'))!;
    const body = JSON.parse(String((create[1] as RequestInit).body));
    expect(body).toMatchObject({ type: 'download', who_made: 'i_did', is_supply: false, taxonomy_id: 2078, price: 7.99 });
    // Only the English assets were downloaded (never the Georgian store cover/video).
    const downloaded = fetchImpl.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('https://cdn.test'));
    expect(downloaded.some((u) => u.includes('-ka'))).toBe(false);
    expect(downloaded).toContain('https://cdn.test/v-en.mp4');
    expect(body.tags[0]).toBe('wabi sabi art'); // trend tags first
    expect(body.description).toMatch(/AI image tools/);
    expect(body).not.toHaveProperty('state'); // never activated
    expect(calls.filter((c) => c.path.endsWith('/images')).length).toBe(3);
    expect(db.products[0].etsyListingId).toBe('900');
    expect(db.items[0]).toMatchObject({ etsyStatus: 'DONE' });
    expect(db.items[0].steps.etsy.editUrl).toContain('/edit/900');
  });

  it('is idempotent: a second run updates the same draft instead of creating another', async () => {
    const { fetchImpl, calls } = etsyFake();
    await publishProductToEtsy('p1', { fetchImpl: fetchImpl as never, skipVision: true });
    await publishProductToEtsy('p1', { fetchImpl: fetchImpl as never, skipVision: true });
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/shops/555/listings')).toHaveLength(1);
    expect(calls.filter((c) => c.method === 'PATCH' && c.path === '/shops/555/listings/900')).toHaveLength(1);
    // Old files are deleted before the new upload; images overwrite by rank.
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/shops/555/listings/900/files/1')).toBe(true);
  });

  it('default "always portal": the only digital files are the access PDF + the English size guide', async () => {
    db.conn!.alwaysUsePortal = true;
    db.products[0].etsyAssets.files.push({ url: 'cdcblob://product-file-guide', name: 'Printing-and-Size-Guide.pdf', bytes: 3 });
    const { fetchImpl } = etsyFake();
    const uploaded: string[] = [];
    const spy = jest.fn(async (u: string, init?: RequestInit) => {
      if (String(u).endsWith('/files') && init?.method === 'POST') uploaded.push(String((init.body as FormData).get('name')));
      return fetchImpl(u, init);
    });
    const r = await publishProductToEtsy('p1', { fetchImpl: spy as never, skipVision: true });
    expect(uploaded).toEqual(['CDC_Studio_Download_Access.pdf', 'Printing-and-Size-Guide.pdf']);
    expect(r.portalUrl).toMatch(/\/en\/studio-download\/[A-Za-z0-9_-]{43}$/);
  });

  it('marks the item FAILED with the reason when Etsy rejects the listing', async () => {
    const fetchImpl = jest.fn(async (u: string, init?: RequestInit) => {
      if (u.endsWith('/seller-taxonomy/nodes')) return res(200, { results: [{ id: 2078, name: 'Digital Prints' }] });
      if ((init?.method ?? 'GET') === 'POST') return res(400, { error: 'Invalid taxonomy' });
      return res(200, {});
    });
    await expect(publishProductToEtsy('p1', { fetchImpl: fetchImpl as never, skipVision: true })).rejects.toThrow(/Invalid taxonomy/);
    expect(db.items[0].etsyStatus).toBe('FAILED');
    expect(db.products[0].etsyError).toMatch(/Invalid taxonomy/);
  });
});
