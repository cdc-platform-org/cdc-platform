// Etsy unlock form: order number / email normalization and the unlock path.
// The CASES table is mirrored in Frontend/src/utils/__tests__/etsyOrderNumber.test.ts
// so the form and the API clean the input identically.
import { EtsyAccessError, normalizeEmail, normalizeOrderNumber, unlockPage } from '../etsyAccessService';

type Row = Record<string, any>;
const db: { pages: Row[]; claims: Row[]; orders: Row[] } = { pages: [], claims: [], orders: [] };

jest.mock('../../../lib/prisma', () => ({
  prisma: {
    etsyAccessPage: {
      findUnique: jest.fn(async ({ where }: any) => db.pages.find((p) => p.slug === where.slug) ?? null),
    },
    etsyAccessClaim: {
      count: jest.fn(async ({ where }: any) => db.claims.filter((c) => c.pageId === where.pageId && c.orderNumber === where.orderNumber && !c.revoked).length),
      create: jest.fn(async ({ data }: any) => (db.claims.push({ id: `c${db.claims.length + 1}`, revoked: false, ...data }), data)),
    },
    etsyOrder: { findUnique: jest.fn(async ({ where }: any) => db.orders.find((o) => o.orderNumber === where.orderNumber) ?? null) },
  },
}));

// Only the unlock path is exercised; keep the blob-storage client out of it.
jest.mock('../productFileDelivery', () => ({ resolveProductFileDeliveryUrl: jest.fn() }));

const CASES: [string, unknown, string | null][] = [
  ['plain digits', '3123456789', '3123456789'],
  ['leading hash', '#3123456789', '3123456789'],
  ['hash and spaces around', '  # 3123456789  ', '3123456789'],
  ['grouped by spaces', '3123 456 789', '3123456789'],
  ['grouped one digit first', '3 123 456 789', '3123456789'],
  ['grouped by commas', '3,123,456,789', '3123456789'],
  ['grouped by dashes', '3-123-456-789', '3123456789'],
  ['grouped by dots', '3.123.456.789', '3123456789'],
  ['full-width digits', '３１２３４５６７８９', '3123456789'],
  ['zero-width space from a copy', '3123456789\u200B', '3123456789'],
  ['non-breaking spaces', '\u00A03123456789\u00A0', '3123456789'],
  ['number given as a JSON number', 3123456789, '3123456789'],
  ['"Order #" prefix', 'Order #3123456789', '3123456789'],
  ['"No." prefix', 'No. 3123456789', '3123456789'],
  ['pasted line with item count', 'Order #3123456789 (2 items)', '3123456789'],
  ['pasted line with comma and count', 'Order number: 3123456789, 2 items', '3123456789'],
  ['date before the number', 'Ordered 2026-11-27, order #3123456789', '3123456789'],
  ['order page link', 'https://www.etsy.com/your/orders/3123456789', '3123456789'],
  ['grouped number inside a sentence', 'Order #3 123 456 789 (2 items)', '3123456789'],
  ['shortest accepted', '123456', '123456'],
  ['longest accepted', '123456789012', '123456789012'],
  ['too short', '12345', null],
  ['too long', '1234567890123', null],
  ['only a hash', '#', null],
  ['letters only', 'abc', null],
  ['too few digits in a sentence', 'Order #12', null],
  ['empty', '', null],
  ['whitespace only', '   ', null],
  ['null', null, null],
  ['undefined', undefined, null],
  ['object', { a: 1 }, null],
];

describe('normalizeOrderNumber', () => {
  it.each(CASES)('%s', (_name, input, expected) => {
    expect(normalizeOrderNumber(input)).toBe(expected);
  });

  it('ignores everything past 500 characters instead of scanning it', () => {
    expect(normalizeOrderNumber(`${'x'.repeat(600)} 3123456789`)).toBeNull();
  });
});

describe('normalizeEmail', () => {
  it('trims and lower-cases', () => {
    expect(normalizeEmail('  Buyer@Example.COM ')).toBe('buyer@example.com');
  });

  it('rejects text that is not an address', () => {
    expect(normalizeEmail('buyer@')).toBeNull();
    expect(normalizeEmail('not an email')).toBeNull();
    expect(normalizeEmail('')).toBeNull();
  });
});

describe('unlockPage with messy order numbers', () => {
  beforeEach(() => {
    db.pages = [{ id: 'page1', slug: 'slug1', isActive: true, requireImportedOrder: false, maxDevicesPerOrder: 2 }];
    db.claims = [];
    db.orders = [];
  });

  const attempt = (orderNumber: unknown, email: unknown = 'Buyer@Example.com') => unlockPage({ slug: 'slug1', orderNumber, email });

  it('stores one canonical number, so every spelling shares the same device limit', async () => {
    await attempt('#3123456789');
    await attempt('Order #3 123 456 789');
    expect(db.claims.map((c) => c.orderNumber)).toEqual(['3123456789', '3123456789']);
    expect(db.claims[0].email).toBe('buyer@example.com');
    await expect(attempt('3123456789')).rejects.toMatchObject({ code: 'DEVICE_LIMIT', status: 429 });
  });

  it('answers INVALID_ORDER (400) for a number that cannot be an Etsy order', async () => {
    await expect(attempt('12345')).rejects.toMatchObject({ code: 'INVALID_ORDER', status: 400 });
    expect(db.claims).toHaveLength(0);
  });

  it('answers INVALID_EMAIL (400) for a bad address', async () => {
    await expect(attempt('3123456789', 'buyer@')).rejects.toMatchObject({ code: 'INVALID_EMAIL', status: 400 });
  });

  it('keeps strict mode: an order that was never imported is ORDER_NOT_FOUND', async () => {
    db.pages[0].requireImportedOrder = true;
    await expect(attempt('#3123456789')).rejects.toBeInstanceOf(EtsyAccessError);
    await expect(attempt('#3123456789')).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND', status: 404 });
    db.orders.push({ orderNumber: '3123456789', blocked: false });
    await expect(attempt('#3123456789')).resolves.toHaveProperty('token');
  });

  it('keeps blocking blocked orders whatever the formatting', async () => {
    db.orders.push({ orderNumber: '3123456789', blocked: true });
    await expect(attempt('# 3123 456 789')).rejects.toMatchObject({ code: 'ORDER_BLOCKED', status: 403 });
  });
});
