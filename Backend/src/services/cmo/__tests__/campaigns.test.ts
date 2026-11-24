import { prisma } from '../../../lib/prisma';
import { campaignCaption, planProductCampaigns, runCampaignQueue } from '../campaigns';
import { publishContent } from '../channels';

jest.mock('../../../lib/prisma', () => ({ prisma: {
  digitalProduct: { findUnique: jest.fn() }, pipelineItem: { findFirst: jest.fn() },
  cmoCampaign: { findMany: jest.fn(), upsert: jest.fn(), update: jest.fn() },
  cmoJob: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  cmoTask: { findMany: jest.fn(), updateMany: jest.fn(), update: jest.fn(), createMany: jest.fn() },
  $transaction: jest.fn(async (operations: unknown[]) => Promise.all(operations)),
} }));
const db = prisma as jest.Mocked<typeof prisma>;
const task = { id: 'task1', status: 'SCHEDULED', channel: 'INSTAGRAM', format: 'IMAGE',
  scheduledAt: new Date('2026-11-25T10:00:00Z'), campaign: { productId: 'product1', market: 'GE' }, payload: {} };
beforeEach(() => {
  jest.resetAllMocks();
  process.env.CMO_ENABLED = 'true';
  (db.cmoTask.findMany as jest.Mock).mockResolvedValue([task]);
  (db.cmoTask.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (db.cmoTask.update as jest.Mock).mockResolvedValue({});
  (db.digitalProduct.findUnique as jest.Mock).mockResolvedValue({ id: 'product1', status: 'APPROVED', createdByAgent: true,
    title: 'ქართული პროდუქტი', titleEn: 'English product', etsyListingId: null, imageUrl: 'https://cdn.test/product.jpg', previewImages: [] });
});
it('does no work while disabled', async () => {
  process.env.CMO_ENABLED = 'false';
  await runCampaignQueue(); await planProductCampaigns('p1');
  expect(db.cmoTask.findMany).not.toHaveBeenCalled(); expect(db.digitalProduct.findUnique).not.toHaveBeenCalled();
});
it('does not publish when another instance won the claim', async () => {
  (db.cmoTask.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  const publish = jest.fn();
  await runCampaignQueue(new Date(), publish);
  expect(publish).not.toHaveBeenCalled();
});
it('rechecks approval immediately before publishing', async () => {
  (db.digitalProduct.findUnique as jest.Mock).mockResolvedValue({ status: 'ARCHIVED' });
  const publish = jest.fn();
  await runCampaignQueue(new Date(), publish);
  expect(publish).not.toHaveBeenCalled();
  expect(db.cmoTask.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'SKIPPED' }) }));
});
it('quarantines ambiguous external outcomes without scheduling an automatic retry', async () => {
  const publish = jest.fn(async () => { throw new Error('network disconnected after remote publication'); });
  await runCampaignQueue(new Date(), publish);
  expect(db.cmoTask.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'UNKNOWN' }) }));
  expect(publish).toHaveBeenCalledTimes(1);
});
it('persists remote ids after a confirmed publication', async () => {
  const publish = jest.fn<typeof publishContent>().mockResolvedValue({ status: 'PUBLISHED', id: 'remote1' });
  expect(await runCampaignQueue(new Date(), publish)).toEqual({ published: 1, skipped: 0 });
  expect(db.cmoTask.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'PUBLISHED', externalId: 'remote1' }) }));
});
it('creates an atomic eleven-task drip calendar, with no international fallback when Etsy is absent', async () => {
  (db.pipelineItem.findFirst as jest.Mock).mockResolvedValue({ id: 'pipeline1' });
  (db.cmoCampaign.findMany as jest.Mock).mockResolvedValue([]);
  (db.cmoCampaign.upsert as jest.Mock).mockResolvedValue({ id: 'campaign1' });
  (db.cmoJob.create as jest.Mock).mockResolvedValue({});
  const assets = { carousel: ['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg'], reel: 'r.mp4', story: 's.jpg', pin: 'p.jpg', education: 'e.jpg', reminder: 'm.jpg' };
  expect(await planProductCampaigns('product1', new Date('2026-11-25T08:00:00Z'), { download: async () => Buffer.from('image'), assets: async () => assets })).toBe(1);
  expect(db.cmoCampaign.upsert).toHaveBeenCalledTimes(1);
  const rows = (db.cmoTask.createMany as jest.Mock).mock.calls[0][0].data;
  expect(rows).toHaveLength(11);
  expect(rows.filter((r: { format: string }) => r.format === 'REEL')).toHaveLength(2);
  expect(rows.find((r: { stage: string }) => r.stage === 'EDUCATION').scheduledAt.toISOString()).toBe('2026-11-28T16:00:00.000Z');
  expect(db.$transaction).toHaveBeenCalled();
});
it('preserves paused campaigns and never enrolls a non-Studio product', async () => {
  (db.pipelineItem.findFirst as jest.Mock).mockResolvedValue(null);
  expect(await planProductCampaigns('product1')).toBe(0);
  expect(db.cmoCampaign.upsert).not.toHaveBeenCalled();
});
it('separates Georgian and English captions and avoids invented social proof', () => {
  const p = { title: 'ქართული პროდუქტი', titleEn: 'English product' };
  expect(campaignCaption(p, 'GE', 'LAUNCH', 'https://cdc.org.ge/store/1')).toContain('ქართული პროდუქტი');
  const en = campaignCaption(p, 'US', 'REMINDER', 'https://etsy.com/listing/1');
  expect(en).toContain('English product'); expect(en).not.toContain('ქართული'); expect(en).not.toMatch(/bestseller|sold out|reviews/i);
});
