import { randomUUID } from 'crypto';
import { prisma } from '../../lib/prisma';
import { createUser, createCourse } from '../../test/factories';

const mockSendGiftCardEmail = jest.fn();
const mockSendBuyerEmail = jest.fn();
const mockSendBuyerCopy = jest.fn();
jest.mock('../integrations/emailService', () => ({
  ...jest.requireActual('../integrations/emailService'),
  sendGiftCardEmail: (...args: unknown[]) => mockSendGiftCardEmail(...args),
  sendGiftCardDeliveredToBuyerEmail: (...args: unknown[]) => mockSendBuyerEmail(...args),
  sendGiftCardToBuyerEmail: (...args: unknown[]) => mockSendBuyerCopy(...args),
}));

import { fulfillGiftCardPurchase, sweepScheduledGiftCards, getGiftCardBalance, generateGiftCode, issueComplimentaryGiftCard, GIFT_CARD_MIN_GEL, GIFT_CARD_MAX_GEL, GIFT_CARD_PRESETS_GEL } from '../payments/giftCardService';
import { issueComplimentaryGiftCardSchema, checkoutGiftCardSchema } from '../../schemas/giftCardSchemas';
import { computePromoPrice, quotePromoToCheckout, claimPromoRedemption, giftCardAmountOf, findValidPromoCode, PromoCodeError } from '../payments/couponService';
import { applyBogPaymentResult } from '../../routes/payments';
import { buildGiftCardEmailHtml } from '../integrations/emailService';

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(() => {
  mockSendGiftCardEmail.mockReset();
  mockSendBuyerEmail.mockReset();
  mockSendBuyerCopy.mockReset();
});

async function createPaidGiftCard(opts: { amount?: number; deliverAt?: Date; recipientEmail?: string | null } = {}) {
  const buyer = await createUser();
  const card = await prisma.giftCard.create({
    data: {
      purchaserId: buyer.id,
      amount: opts.amount ?? 5000,
      senderName: 'ნინო',
      recipientName: 'გიორგი',
      recipientEmail: opts.recipientEmail === undefined ? `r-${randomUUID()}@example.com` : opts.recipientEmail,
      message: 'გილოცავ! <b>xss</b>',
      deliverAt: opts.deliverAt ?? new Date(),
    },
  });
  return { buyer, card };
}

describe('gift cards', () => {
  it('generates readable GIFT-XXXX-XXXX codes', () => {
    for (let i = 0; i < 50; i++) expect(generateGiftCode()).toMatch(/^GIFT-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  });

  it('a gift card pays down the current (sale) price, never below zero', () => {
    const gift = { discountPercent: null, discountAmount: 2000, isGiftCard: true };
    expect(computePromoPrice(7000, 10000, gift)).toBe(5000);
    expect(computePromoPrice(1500, 1500, gift)).toBe(0);
  });

  it('fulfilment mints one ALL-products code with a 1-year expiry and emails the recipient; retries are no-ops', async () => {
    const { card } = await createPaidGiftCard();
    expect((await fulfillGiftCardPurchase(card.id)).handled).toBe(true);
    expect((await fulfillGiftCardPurchase(card.id)).handled).toBe(false);

    const fresh = await prisma.giftCard.findUniqueOrThrow({ where: { id: card.id }, include: { promoCode: true } });
    expect(fresh.status).toBe('DELIVERED');
    expect(fresh.promoCode).toMatchObject({ isGiftCard: true, applicableType: 'ALL', discountAmount: 5000, isActive: true });
    const days = (fresh.promoCode!.expiresAt!.getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(364);
    expect(mockSendGiftCardEmail).toHaveBeenCalledTimes(1);
    expect(mockSendGiftCardEmail.mock.calls[0][0]).toMatchObject({ code: fresh.promoCode!.code, amountTetri: 5000 });
    expect(mockSendBuyerEmail).toHaveBeenCalledTimes(1);
  });

  it('a card scheduled for later is only emailed once its date arrives', async () => {
    const { card } = await createPaidGiftCard({ deliverAt: new Date(Date.now() + 3 * 86400000) });
    await fulfillGiftCardPurchase(card.id);
    expect((await prisma.giftCard.findUniqueOrThrow({ where: { id: card.id } })).status).toBe('SCHEDULED');
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();

    expect((await sweepScheduledGiftCards()).deliveredIds).not.toContain(card.id);
    await prisma.giftCard.update({ where: { id: card.id }, data: { deliverAt: new Date(Date.now() - 1000) } });
    expect((await sweepScheduledGiftCards()).deliveredIds).toContain(card.id);
    expect((await sweepScheduledGiftCards()).deliveredIds).not.toContain(card.id);
    expect(mockSendGiftCardEmail).toHaveBeenCalledTimes(1);
  });

  it('spends only what a purchase used, keeps the rest, and gives it back when the payment fails', async () => {
    const { card } = await createPaidGiftCard({ amount: 5000 });
    await fulfillGiftCardPurchase(card.id);
    const code = (await prisma.giftCard.findUniqueOrThrow({ where: { id: card.id }, include: { promoCode: true } })).promoCode!.code;
    const buyer = await createUser();
    const course = await createCourse({ originalPrice: 3000 });

    // 30 GEL course, 50 GEL card: free, 20 GEL left.
    const q1 = await quotePromoToCheckout(code, 'COURSE', course.id, 3000);
    expect(q1.chargeAmount).toBe(0);
    expect(giftCardAmountOf(q1.appliedPromo)).toBe(3000);
    await claimPromoRedemption(q1.appliedPromo!);
    expect((await getGiftCardBalance(code))!.balance).toBe(2000);

    // Next: 30 GEL again, card covers 20, 10 charged; payment then fails.
    const q2 = await quotePromoToCheckout(code, 'COURSE', course.id, 3000);
    expect(q2.chargeAmount).toBe(1000);
    await claimPromoRedemption(q2.appliedPromo!);
    expect((await getGiftCardBalance(code))!.balance).toBe(0);
    await expect(findValidPromoCode(code, 'COURSE', course.id)).rejects.toThrow(PromoCodeError);

    // Re-claiming with a stale quote must not double-spend.
    await expect(claimPromoRedemption(q2.appliedPromo!)).rejects.toThrow(PromoCodeError);

    const payment = await prisma.bogPayment.create({
      data: {
        bogOrderId: `real-${randomUUID()}`, userId: buyer.id, purpose: 'COURSE', paymentModel: 'DIRECT', referenceId: course.id,
        amount: 1000, currency: 'GEL', status: 'PENDING', promoCodeId: q2.appliedPromo!.id, giftCardAmount: giftCardAmountOf(q2.appliedPromo),
      },
    });
    await applyBogPaymentResult(payment.id, 'rejected', {});
    await applyBogPaymentResult(payment.id, 'rejected', {});
    expect((await getGiftCardBalance(code))!.balance).toBe(2000);
  });

  it('a failed gift card purchase is cancelled and never mints a code', async () => {
    const buyer = await createUser();
    const card = await prisma.giftCard.create({
      data: { purchaserId: buyer.id, amount: 2000, senderName: 'A', recipientName: 'B', deliverAt: new Date() },
    });
    const payment = await prisma.bogPayment.create({
      data: { bogOrderId: `real-${randomUUID()}`, userId: buyer.id, purpose: 'GIFT_CARD', paymentModel: 'DIRECT', referenceId: card.id, amount: 2000, currency: 'GEL', status: 'PENDING' },
    });
    await applyBogPaymentResult(payment.id, 'rejected', {});
    const fresh = await prisma.giftCard.findUniqueOrThrow({ where: { id: card.id } });
    expect(fresh.status).toBe('CANCELLED');
    expect(fresh.promoCodeId).toBeNull();
  });

  it('a completed gift card payment mints and delivers the card via the BOG callback path', async () => {
    const { buyer, card } = await createPaidGiftCard({ recipientEmail: null });
    const payment = await prisma.bogPayment.create({
      data: { bogOrderId: `real-${randomUUID()}`, userId: buyer.id, purpose: 'GIFT_CARD', paymentModel: 'DIRECT', referenceId: card.id, amount: 5000, currency: 'GEL', status: 'PENDING' },
    });
    await applyBogPaymentResult(payment.id, 'completed', {});
    const fresh = await prisma.giftCard.findUniqueOrThrow({ where: { id: card.id } });
    expect(fresh.status).toBe('DELIVERED');
    expect(fresh.promoCodeId).not.toBeNull();
    // No recipient email ("send it to me") → the buyer gets the card in their own inbox, the recipient nothing.
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
    expect(mockSendBuyerEmail).not.toHaveBeenCalled();
    expect(mockSendBuyerCopy).toHaveBeenCalledTimes(1);
    expect(mockSendBuyerCopy.mock.calls[0][0]).toMatchObject({ to: buyer.email, code: (await prisma.promoCode.findUniqueOrThrow({ where: { id: fresh.promoCodeId! } })).code, amountTetri: 5000 });
  });

  it('the buyer-copy email is worded for the buyer and still carries the code', () => {
    const html = buildGiftCardEmailHtml({
      to: 'b@example.com', code: 'GIFT-ABCD-2345', amountTetri: 30000, senderName: 'ნინო', recipientName: 'გიორგი',
      message: null, design: 'classic', expiresAt: null, suggestedItem: 'AI Business English', suggestedUrl: null, audience: 'buyer',
    });
    expect(html).toContain('GIFT-ABCD-2345');
    expect(html).toContain('/dashboard/gift-cards');
    expect(html).toContain('შენ ურჩევ');
    expect(html).not.toContain('გიგზავნის საჩუქარს');
  });

  it('an admin card without a recipient email sends nothing to the admin', async () => {
    const admin = await createUser();
    await issueComplimentaryGiftCard({
      issuedById: admin.id, amountTetri: 10000, senderName: 'CDC', recipientName: 'Org', recipientType: 'ORGANIZATION',
      recipientEmail: null, message: null, design: 'classic', deliverAt: new Date(),
    });
    expect(mockSendBuyerCopy).not.toHaveBeenCalled();
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
  });

  it('public purchase accepts 20–5000 GEL, and every preset (incl. the 300 course card) is inside the range', () => {
    const base = { senderName: 'A', recipientName: 'B' };
    expect(GIFT_CARD_PRESETS_GEL).toEqual([50, 100, 200, 300, 500]);
    for (const gel of GIFT_CARD_PRESETS_GEL) expect(checkoutGiftCardSchema.safeParse({ ...base, amountGel: gel }).success).toBe(true);
    expect(GIFT_CARD_MIN_GEL).toBe(20);
    expect(GIFT_CARD_MAX_GEL).toBe(5000);
    expect(checkoutGiftCardSchema.safeParse({ ...base, amountGel: 20 }).success).toBe(true);
    expect(checkoutGiftCardSchema.safeParse({ ...base, amountGel: 5000 }).success).toBe(true);
    expect(checkoutGiftCardSchema.safeParse({ ...base, amountGel: 19.99 }).success).toBe(false);
    expect(checkoutGiftCardSchema.safeParse({ ...base, amountGel: 5000.01 }).success).toBe(false);
    expect(checkoutGiftCardSchema.safeParse({ ...base, amountGel: 50.123 }).success).toBe(false);
    // Typed amounts with floating-point noise (20.1 * 100 = 2010.0000000000002) are ordinary prices.
    expect(checkoutGiftCardSchema.safeParse({ ...base, amountGel: 20.1 }).success).toBe(true);
    expect(checkoutGiftCardSchema.safeParse({ ...base, amountGel: 33.07 }).success).toBe(true);
  });

  it('escapes user text in the gift email', () => {
    const html = buildGiftCardEmailHtml({
      to: 'x@example.com', code: 'GIFT-AAAA-BBBB', amountTetri: 5000, senderName: '<script>', recipientName: 'B', message: '<img src=x>', design: 'birthday',
      expiresAt: new Date(), suggestedItem: null, suggestedUrl: 'https://evil.example',
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x>');
    expect(html).not.toContain('evil.example');
    expect(html).toContain('50 <span');
  });

  it('an admin can issue a free gift card to an organization: code minted at once, emailed, no payment row', async () => {
    const admin = await createUser();
    const parsed = issueComplimentaryGiftCardSchema.parse({
      amountGel: 300, recipientName: 'შპს მაგალითი', recipientType: 'ORGANIZATION', recipientEmail: 'HR@Example.com', message: 'მადლობა თანამშრომლობისთვის!',
    });
    expect(parsed.senderName).toBe('CDC');
    expect(parsed.recipientEmail).toBe('hr@example.com');
    const card = await issueComplimentaryGiftCard({
      issuedById: admin.id, amountTetri: parsed.amountGel * 100, senderName: parsed.senderName, recipientName: parsed.recipientName,
      recipientType: parsed.recipientType, recipientEmail: parsed.recipientEmail ?? null, message: parsed.message ?? null, design: parsed.design, deliverAt: new Date(),
    });
    expect(card).toMatchObject({ complimentary: true, recipientType: 'ORGANIZATION', status: 'DELIVERED', purchaserId: admin.id });
    expect(card.promoCode).toMatchObject({ isGiftCard: true, applicableType: 'ALL', discountAmount: 30000 });
    expect(mockSendGiftCardEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'hr@example.com', code: card.promoCode!.code }));
    expect(await prisma.bogPayment.count({ where: { referenceId: card.id } })).toBe(0);
  });

  it('a free gift card can be scheduled for a later day', async () => {
    const admin = await createUser();
    const card = await issueComplimentaryGiftCard({
      issuedById: admin.id, amountTetri: 2000, senderName: 'CDC', recipientName: 'ანა', recipientType: 'PERSON', recipientEmail: 'ana@example.com',
      message: null, design: 'birthday', deliverAt: new Date(Date.now() + 5 * 86400000),
    });
    expect(card.status).toBe('SCHEDULED');
    expect(card.promoCode).not.toBeNull();
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
  });

  it('rejects out-of-range admin amounts', () => {
    expect(issueComplimentaryGiftCardSchema.safeParse({ amountGel: 0, recipientName: 'X' }).success).toBe(false);
    expect(issueComplimentaryGiftCardSchema.safeParse({ amountGel: 5001, recipientName: 'X' }).success).toBe(false);
  });
});
