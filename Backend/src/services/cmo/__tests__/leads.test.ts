import { CmoWebhookEvent } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { captureEvents, replyToEvent, runLeadQueue } from '../leads';
import { graph } from '../channels';
import { findValidPromoCode } from '../../payments/couponService';

jest.mock('../../../lib/prisma', () => ({ prisma: {
  cmoLead: { findUnique: jest.fn(), upsert: jest.fn() },
  cmoWebhookEvent: { createMany: jest.fn(), count: jest.fn(), findMany: jest.fn(), updateMany: jest.fn(), update: jest.fn() },
  cmoTask: { findFirst: jest.fn() }, marketingPost: { findFirst: jest.fn() },
  cmoCampaign: { findFirst: jest.fn() }, digitalProduct: { findUnique: jest.fn(), findFirst: jest.fn() },
} }));
jest.mock('../channels', () => ({ graph: jest.fn(async () => ({ message_id: 'sent1' })) }));
jest.mock('../../payments/couponService', () => ({ findValidPromoCode: jest.fn() }));
const event = (): CmoWebhookEvent => ({ id: 'event1', eventKey: 'ig:comment1', accountId: 'ig1', channel: 'INSTAGRAM', senderId: 'buyer1',
  kind: 'COMMENT', objectId: 'comment1', mediaId: 'media1', text: 'LINK', occurredAt: new Date(), status: 'QUEUED', error: null, createdAt: new Date(), updatedAt: new Date() });
beforeEach(() => {
  jest.clearAllMocks();
  process.env.CMO_ENABLED = 'true'; process.env.CMO_REPLIES_ENABLED = 'true'; process.env.META_PAGE_ID = 'page1';
  process.env.CMO_CDC_PROMO_CODE = 'CDC10'; delete process.env.CMO_AI_REPLIES;
  (prisma.cmoLead.findUnique as jest.Mock).mockResolvedValue(null);
  (prisma.cmoLead.upsert as jest.Mock).mockResolvedValue({ optedOut: false });
  (prisma.cmoTask.findFirst as jest.Mock).mockResolvedValue({ campaign: { productId: 'p1', market: 'GE', destination: 'https://cdc.org.ge/store/p1' } });
  (prisma.cmoWebhookEvent.count as jest.Mock).mockResolvedValue(0);
  (prisma.digitalProduct.findUnique as jest.Mock).mockResolvedValue({ title: 'პრინტი', status: 'APPROVED', price: 1500, discountedPrice: null, saleEndsAt: null });
  (findValidPromoCode as jest.Mock).mockResolvedValue({ code: 'CDC10', isGiftCard: false });
});
it('sends the product link and a valid promo by private reply before acknowledging publicly', async () => {
  expect(await replyToEvent(event())).toBe('DONE');
  expect(graph).toHaveBeenNthCalledWith(1, 'POST', '/page1/messages', expect.objectContaining({ recipient: { comment_id: 'comment1' },
    message: { text: expect.stringContaining('CDC10') } }), expect.any(Function));
  const privateBody = (graph as jest.Mock).mock.calls[0][2];
  expect(privateBody.message.text).toContain('https://cdc.org.ge/store/p1');
  expect(privateBody.message.text).toContain('15.00 GEL');
  expect(graph).toHaveBeenNthCalledWith(2, 'POST', '/comment1/replies', expect.any(Object), expect.any(Function));
});
it('omits expired coupons and gift-card balances', async () => {
  (findValidPromoCode as jest.Mock).mockRejectedValue(new Error('expired'));
  await replyToEvent(event());
  expect((graph as jest.Mock).mock.calls[0][2].message.text).not.toContain('CDC10');
  jest.clearAllMocks();
  (findValidPromoCode as jest.Mock).mockResolvedValue({ code: 'GIFT', isGiftCard: true });
  await replyToEvent(event());
  expect((graph as jest.Mock).mock.calls[0][2].message.text).not.toContain('GIFT');
});
it('never sends a message outside the private-reply window or to opted-out leads', async () => {
  const stale = event(); stale.occurredAt = new Date(Date.now() - 8 * 86400000);
  expect(await replyToEvent(stale)).toBe('SKIPPED');
  (prisma.cmoLead.upsert as jest.Mock).mockResolvedValue({ optedOut: true });
  expect(await replyToEvent(event())).toBe('SKIPPED');
  expect(graph).not.toHaveBeenCalled();
});
it('does not reply to unrecognized posts or exceed a lead daily cap', async () => {
  (prisma.cmoTask.findFirst as jest.Mock).mockResolvedValue(null);
  (prisma.marketingPost.findFirst as jest.Mock).mockResolvedValue(null);
  expect(await replyToEvent(event())).toBe('SKIPPED');
  (prisma.cmoTask.findFirst as jest.Mock).mockResolvedValue({ campaign: { productId: 'p1', market: 'GE', destination: 'https://cdc.org.ge/store/p1' } });
  (prisma.cmoWebhookEvent.count as jest.Mock).mockResolvedValue(10);
  expect(await replyToEvent(event())).toBe('SKIPPED');
  expect(graph).not.toHaveBeenCalled();
});
it('deduplicates webhook deliveries and applies STOP before the delivery queue runs', async () => {
  (prisma.cmoWebhookEvent.createMany as jest.Mock).mockResolvedValue({ count: 1 });
  const inbound = { ...event(), kind: 'MESSAGE' as const, channel: 'INSTAGRAM' as const, text: 'STOP', mediaId: undefined };
  expect(await captureEvents([inbound])).toBe(1);
  expect(prisma.cmoLead.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ optedOut: true }) }));
  expect(prisma.cmoWebhookEvent.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
});
it('quarantines uncertain sends so provider retries cannot send the same DM again', async () => {
  (prisma.cmoWebhookEvent.findMany as jest.Mock).mockResolvedValue([event()]);
  (prisma.cmoWebhookEvent.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  (graph as jest.Mock).mockRejectedValueOnce(new Error('timeout after remote send'));
  await runLeadQueue();
  expect(prisma.cmoWebhookEvent.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'UNKNOWN' }) }));
  expect(graph).toHaveBeenCalledTimes(1);
});
