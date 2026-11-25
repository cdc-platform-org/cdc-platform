import { prisma } from '../../../lib/prisma';
import { analyticsBucket, collectEtsyOrders, collectMetaMetrics, insightValue, performanceFeedback } from '../analytics';

jest.mock('../../../lib/prisma', () => ({ prisma: { etsyConnection: { findFirst: jest.fn() },
  digitalProduct: { findMany: jest.fn() }, cmoMetricSnapshot: { findMany: jest.fn() } } }));
beforeEach(() => { jest.resetAllMocks(); process.env.META_PAGE_ACCESS_TOKEN = 'test-token'; process.env.CMO_ENABLED = 'true'; });
const response = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => data }) as Response;
it('distinguishes missing metrics from zero and shares a bucket for 48 hours', () => {
  expect(insightValue({ data: [] })).toBeNull();
  expect(insightValue({ data: [{ values: [{ value: 0 }] }] })).toBe(0);
  expect(insightValue({ data: [{ total_value: { value: 7 } }] })).toBe(7);
  expect(analyticsBucket(new Date(0))).toBe(analyticsBucket(new Date(47 * 3600000)));
  expect(analyticsBucket(new Date(48 * 3600000))).not.toBe(analyticsBucket(new Date(0)));
});
it('isolates unsupported Meta metrics and never reports invented link clicks', async () => {
  const f = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(async url => {
    const metric = new URL(String(url)).searchParams.get('metric');
    if (metric === 'saved') return response({ error: { code: 100 } }, 400);
    return response({ data: [{ values: [{ value: metric === 'reach' ? 50 : 8 }] }] });
  });
  expect(await collectMetaMetrics('INSTAGRAM', 'post1', 'REEL', f)).toMatchObject({ reach: 50, engagement: 8, saves: null, linkClicks: null,
    unavailable: { saves: expect.any(String), linkClicks: expect.any(String) } });
});
it('does not call Etsy receipts without the required scope', async () => {
  (prisma.etsyConnection.findFirst as jest.Mock).mockResolvedValue({ scopes: 'listings_r shops_r' });
  const request = jest.fn();
  expect(await collectEtsyOrders(new Date(), request)).toMatchObject({ complete: false });
  expect(request).not.toHaveBeenCalled();
});
it('paginates Etsy receipts and counts distinct paid orders per listing, not line items', async () => {
  (prisma.etsyConnection.findFirst as jest.Mock).mockResolvedValue({ scopes: 'transactions_r listings_r' });
  const request = jest.fn().mockResolvedValueOnce({ count: 101, results: Array.from({ length: 100 }, (_, i) => ({
    receipt_id: i, is_paid: true, transactions: [{ listing_id: 123 }, { listing_id: 123 }],
  })) }).mockResolvedValueOnce({ count: 101, results: [{ receipt_id: 100, is_paid: false, transactions: [{ listing_id: 123 }] }] });
  const result = await collectEtsyOrders(new Date(), request);
  expect(result.complete).toBe(true); expect(result.orders.get('123')).toBe(100);
  expect(request.mock.calls[1][1]).toContain('offset=100');
});
it('withholds counts for incomplete Etsy pagination', async () => {
  (prisma.etsyConnection.findFirst as jest.Mock).mockResolvedValue({ scopes: 'transactions_r' });
  const result = await collectEtsyOrders(new Date(), jest.fn().mockResolvedValue({ count: 50, results: [] }));
  expect(result.complete).toBe(false); expect(result.orders.size).toBe(0);
});
it('feeds only latest aggregate snapshots into generation context', async () => {
  (prisma.digitalProduct.findMany as jest.Mock).mockResolvedValue([{ id: 'p1', title: 'პრინტი', titleEn: 'Print' }]);
  (prisma.cmoMetricSnapshot.findMany as jest.Mock).mockResolvedValue([{ productId: 'p1', source: 'INSTAGRAM', collectedAt: new Date(), metrics: {
    reach: 50, saves: 4, linkClicks: null, unavailable: {}, window: 'lifetime',
  } }]);
  const lines = await performanceFeedback();
  expect(lines[0]).toContain('saves=4'); expect(lines[0]).toContain('no causal attribution'); expect(lines[0]).not.toContain('linkClicks=0');
  expect(prisma.cmoMetricSnapshot.findMany).toHaveBeenCalledWith(expect.objectContaining({ distinct: ['source', 'externalId'] }));
});
