/**
 * BOG checkout for a student's own 30-day AI Course Mentor pass: POST /checkout/mentor-pass/:tier (tier BASIC | MENTOR, no auto-renew).
 * Promo codes and gift cards are re-validated here (couponService, AI_TOOL target "mentor-pass:<TIER>"); a 100% code (e.g. a free
 * test code from the admin) grants the period at once without a BOG order, and the tier's AI limits still apply.
 * Fulfilment: services/courseMentorAgent/seats/passService.ts. Prices: config/courseMentorPricing.ts.
 */
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { PromoCode } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { authenticate, requireApproved } from '../../middleware/auth';
import { MENTOR_PASS_PRICE_MINOR, MENTOR_PASS_PROMO_TARGET, isMentorPassTier } from '../../config/courseMentorPricing';
import { paymentModelForPurpose } from '../../services/payments/paymentModel';
import { applyPromoToCheckout, giftCardAmountOf, PromoCodeError } from '../../services/payments/couponService';
import { grantMentorPassPeriod } from '../../services/courseMentorAgent/seats/passService';
import { checkoutRateLimit, CALLBACK_URL, checkoutLang, resultRedirects, findReusablePendingOrder, createBogOrderOrRespond } from './shared';

const router = Router();

router.post('/checkout/mentor-pass/:tier', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const tier = String(req.params.tier).toUpperCase();
  if (!isMentorPassTier(tier)) return res.status(404).json({ message: 'Unknown mentor pass.' });
  const userId = req.user!.id;

  const requestedPromoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode.trim().toUpperCase() : '';
  const requestedPromoId = requestedPromoCode
    ? (await prisma.promoCode.findUnique({ where: { code: requestedPromoCode }, select: { id: true } }))?.id ?? 'unknown-promo'
    : null;
  // Never accepts a client-supplied price or period.
  const reusable = await findReusablePendingOrder(userId, 'MENTOR_STUDENT_PASS', tier, undefined, requestedPromoId);
  if (reusable) return res.json({ paymentId: reusable.id, redirectUrl: reusable.redirectUrl });

  let amount = MENTOR_PASS_PRICE_MINOR[tier];
  let appliedPromo: PromoCode | null = null;
  if (requestedPromoCode) {
    try {
      const applied = await applyPromoToCheckout(requestedPromoCode, 'AI_TOOL', MENTOR_PASS_PROMO_TARGET(tier), amount);
      amount = applied.chargeAmount;
      appliedPromo = applied.appliedPromo;
    } catch (err) {
      if (err instanceof PromoCodeError) return res.status(400).json({ message: err.message });
      throw err;
    }
  }

  if (amount <= 0) {
    // Fully covered by a promo or gift card: the payment is recorded as done and the period granted in the same transaction.
    const payment = await prisma.$transaction(async (tx) => {
      const created = await tx.bogPayment.create({ data: {
        bogOrderId: `promo-${crypto.randomUUID()}`, userId, purpose: 'MENTOR_STUDENT_PASS', paymentModel: paymentModelForPurpose('MENTOR_STUDENT_PASS'),
        referenceId: tier, amount: 0, currency: 'GEL', status: 'COMPLETED', completedAt: new Date(),
        promoCodeId: appliedPromo?.id ?? null, giftCardAmount: giftCardAmountOf(appliedPromo),
      } });
      await grantMentorPassPeriod(tx, userId, tier, created.id);
      return created;
    });
    return res.status(201).json({ paymentId: payment.id, redirectUrl: null, enrolled: true });
  }

  const payment = await prisma.bogPayment.create({ data: {
    bogOrderId: `pending-${crypto.randomUUID()}`, userId, purpose: 'MENTOR_STUDENT_PASS', paymentModel: paymentModelForPurpose('MENTOR_STUDENT_PASS'),
    referenceId: tier, amount, currency: 'GEL', status: 'PENDING',
    promoCodeId: appliedPromo?.id ?? null, giftCardAmount: giftCardAmountOf(appliedPromo),
  } });
  const { successRedirectUrl, failRedirectUrl } = resultRedirects(payment.id);
  const order = await createBogOrderOrRespond(res, {
    externalOrderId: payment.id, amount, currency: 'GEL', basketItemName: `CDC AI Mentor ${tier === 'MENTOR' ? 'Mentor' : 'Basic'} — 30 days`,
    callbackUrl: CALLBACK_URL, successRedirectUrl, failRedirectUrl, lang: checkoutLang(req),
  });
  if (!order) return;
  await prisma.bogPayment.update({ where: { id: payment.id }, data: { bogOrderId: order.bogOrderId, redirectUrl: order.redirectUrl } });
  res.status(201).json({ paymentId: payment.id, redirectUrl: order.redirectUrl });
});

export default router;
