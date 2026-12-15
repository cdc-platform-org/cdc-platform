/**
 * BOG checkout for a top-up of AI-tool credits (5 / 10 / 15 GEL packs).
 * Pack prices: services/aiCredits/creditCosts.ts, always read server-side. Credits are added by the
 * BOG callback (bogCallback.ts -> completeAiCreditTopup). Promo codes are not accepted on top-ups:
 * the packs are priced for ~85% margin.
 */
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { authenticate, requireApproved } from '../../middleware/auth';
import { paymentModelForPurpose } from '../../services/payments/paymentModel';
import { findTopupPack } from '../../services/aiCredits/creditCosts';
import { hasPaidToolPass } from '../../services/aiCredits/creditService';
import { checkoutRateLimit, CALLBACK_URL, checkoutLang, resultRedirects, createBogOrderOrRespond } from './shared';

const router = Router();

router.post('/checkout/ai-credits/:packId', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const pack = findTopupPack(req.params.packId);
  if (!pack) return res.status(404).json({ message: 'Unknown credit pack.' });
  const userId = req.user!.id;
  // Credits only mean something with the pass: refuse instead of selling credits that can never be spent.
  if (!(await hasPaidToolPass(userId))) {
    return res.status(403).json({ code: 'PASS_REQUIRED', message: 'Credits can be added once you have an active AI tools pass.' });
  }

  // Double-click protection: reuse a fresh PENDING order for the same pack.
  const fresh = await prisma.bogPayment.findFirst({
    where: { userId, purpose: 'AI_CREDITS', status: 'PENDING', createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) }, redirectUrl: { not: null } },
    orderBy: { createdAt: 'desc' },
  });
  if (fresh) {
    const topup = await prisma.aiCreditTopup.findUnique({ where: { id: fresh.referenceId }, select: { packId: true } });
    if (topup?.packId === pack.id) return res.status(200).json({ paymentId: fresh.id, redirectUrl: fresh.redirectUrl });
  }

  const payment = await prisma.$transaction(async (tx) => {
    const topup = await tx.aiCreditTopup.create({ data: { userId, packId: pack.id, credits: pack.credits, amountTetri: pack.priceTetri } });
    return tx.bogPayment.create({
      data: {
        bogOrderId: `pending-${crypto.randomUUID()}`,
        userId,
        purpose: 'AI_CREDITS',
        paymentModel: paymentModelForPurpose('AI_CREDITS'),
        referenceId: topup.id,
        amount: pack.priceTetri,
        currency: 'GEL',
        status: 'PENDING',
      },
    });
  });

  const { successRedirectUrl, failRedirectUrl } = resultRedirects(payment.id, req);
  const order = await createBogOrderOrRespond(res, {
    externalOrderId: payment.id,
    amount: pack.priceTetri,
    currency: 'GEL',
    basketItemName: `AI credits: ${pack.credits}`,
    callbackUrl: CALLBACK_URL,
    successRedirectUrl,
    failRedirectUrl,
    lang: checkoutLang(req),
  });
  if (!order) return;
  const updated = await prisma.bogPayment.update({ where: { id: payment.id }, data: { bogOrderId: order.bogOrderId, redirectUrl: order.redirectUrl } });
  res.status(201).json({ paymentId: updated.id, redirectUrl: order.redirectUrl });
});

export default router;
