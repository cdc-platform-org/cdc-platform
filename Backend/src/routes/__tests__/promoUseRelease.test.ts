/**
 * QA block 2 regression: a checkout claims one promo use up front (couponService.claimPromoRedemption). When the
 * payment then FAILS (declined card, abandoned BOG order, expired Stripe session) that use must go back, otherwise a
 * capped / single-use code is burned by a payment that never happened. Gift cards already did this
 * (giftCardService.releaseGiftCardHold); ordinary percent/amount codes did not.
 * Real test DB; only the payment rows and promo are created by hand.
 */
import { randomUUID } from 'crypto';
import { prisma } from '../../lib/prisma';
import { createUser } from '../../test/factories';
import { applyBogPaymentResult } from '../payments/bogCallback';
import { markStripeCheckoutExpired } from '../stripePayments';
import { reconcilePendingPayments } from '../../services/payments/paymentReconciliationService';

afterAll(async () => {
  await prisma.$disconnect();
});

async function promo(over: { maxUses?: number | null; currentUses?: number; isGiftCard?: boolean; discountAmount?: number | null } = {}) {
  return prisma.promoCode.create({
    data: {
      code: `QA${randomUUID().slice(0, 8).toUpperCase()}`,
      discountPercent: over.isGiftCard ? null : 20,
      discountAmount: over.discountAmount ?? null,
      maxUses: over.maxUses === undefined ? 1 : over.maxUses,
      currentUses: over.currentUses ?? 1,
      isGiftCard: over.isGiftCard ?? false,
    },
  });
}

async function bogPayment(userId: string, promoCodeId: string | null, giftCardAmount = 0) {
  return prisma.bogPayment.create({
    data: {
      bogOrderId: `qa-${randomUUID()}`, userId, purpose: 'QR_CODE', paymentModel: 'DIRECT', referenceId: 'qa',
      amount: 1000, currency: 'GEL', status: 'PENDING', promoCodeId, giftCardAmount,
    },
  });
}

const uses = async (id: string) => (await prisma.promoCode.findUniqueOrThrow({ where: { id } })).currentUses;

describe('promo use is returned when the payment fails', () => {
  it('BOG rejected: a single-use code becomes usable again', async () => {
    const user = await createUser({});
    const p = await promo();
    const pay = await bogPayment(user.id, p.id);
    await applyBogPaymentResult(pay.id, 'rejected', {});
    expect(await uses(p.id)).toBe(0);
  });

  it('a repeated failure callback gives the use back only once', async () => {
    const user = await createUser({});
    const p = await promo({ maxUses: 5, currentUses: 2 });
    const pay = await bogPayment(user.id, p.id);
    await applyBogPaymentResult(pay.id, 'rejected', {});
    await applyBogPaymentResult(pay.id, 'rejected', {});
    expect(await uses(p.id)).toBe(1);
  });

  it('never drops below zero and ignores payments without a promo', async () => {
    const user = await createUser({});
    const p = await promo({ currentUses: 0 });
    await applyBogPaymentResult((await bogPayment(user.id, p.id)).id, 'rejected', {});
    await applyBogPaymentResult((await bogPayment(user.id, null)).id, 'rejected', {});
    expect(await uses(p.id)).toBe(0);
  });

  it('a gift card still gets its balance AND its use back exactly once (no double release)', async () => {
    const user = await createUser({});
    const g = await promo({ isGiftCard: true, discountAmount: 500, maxUses: null, currentUses: 1 });
    const pay = await bogPayment(user.id, g.id, 400);
    await applyBogPaymentResult(pay.id, 'rejected', {});
    const after = await prisma.promoCode.findUniqueOrThrow({ where: { id: g.id } });
    expect(after.discountAmount).toBe(900);
    expect(after.currentUses).toBe(0);
  });

  it('Stripe checkout expired: the use goes back', async () => {
    const user = await createUser({});
    const p = await promo();
    const sp = await prisma.stripePayment.create({
      data: {
        stripeSessionId: `cs_qa_${randomUUID()}`, userId: user.id, purpose: 'QR_CODE', paymentModel: 'DIRECT', referenceId: 'qa',
        amount: 1000, amountGel: 1000, currency: 'USD', status: 'PENDING', promoCodeId: p.id,
      },
    });
    await markStripeCheckoutExpired(sp.id, {});
    expect(await uses(p.id)).toBe(0);
  });

  // A checkout whose gateway order/session was never created (502/501) leaves a PENDING 'pending-…' placeholder; the
  // sweep is the only thing that can free the use it claimed.
  it('sweep: a BOG placeholder (order never created) gives the use back', async () => {
    const user = await createUser({});
    const p = await promo();
    const pay = await prisma.bogPayment.create({
      data: { bogOrderId: `pending-${randomUUID()}`, userId: user.id, purpose: 'QR_CODE', paymentModel: 'DIRECT', referenceId: 'qa', amount: 1000, currency: 'GEL', status: 'PENDING', promoCodeId: p.id, createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000) },
    });
    await reconcilePendingPayments();
    expect((await prisma.bogPayment.findUniqueOrThrow({ where: { id: pay.id } })).status).toBe('FAILED');
    expect(await uses(p.id)).toBe(0);
  });

  it('sweep: a Stripe placeholder (session never created) gives the use back', async () => {
    const user = await createUser({});
    const p = await promo();
    const sp = await prisma.stripePayment.create({
      data: { stripeSessionId: `pending-${randomUUID()}`, userId: user.id, purpose: 'QR_CODE', paymentModel: 'DIRECT', referenceId: 'qa', amount: 1000, amountGel: 1000, currency: 'USD', status: 'PENDING', promoCodeId: p.id, createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000) },
    });
    await reconcilePendingPayments();
    expect((await prisma.stripePayment.findUniqueOrThrow({ where: { id: sp.id } })).status).toBe('FAILED');
    expect(await uses(p.id)).toBe(0);
  });
});
