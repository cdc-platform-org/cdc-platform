/**
 * BOG checkout for one LEGO QR code (1 GEL from 2027-04-01) and spending the
 * bought credit. Price, free period and the atomic spend live in
 * services/payments/qrCodeCredits.ts.
 */
import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireApproved, requireNotBannedOrDeleted } from '../../middleware/auth';
import { paymentModelForPurpose } from '../../services/payments/paymentModel';
import {
  consumeQrCredit, countQrCredits, isQrFreeFor, QR_CREDIT_UNUSED, QR_PAID_STARTS_AT, QR_PRICE_TETRI,
} from '../../services/payments/qrCodeCredits';
import { checkoutRateLimit, CALLBACK_URL, checkoutLang, createBogOrderOrRespond, findReusablePendingOrder, resultRedirects } from './shared';

const router = Router();

router.get('/qr-code/status', authenticate, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  res.json({
    isFreePeriod: await isQrFreeFor(userId),
    freeUntil: QR_PAID_STARTS_AT.toISOString(),
    priceTetri: QR_PRICE_TETRI,
    availableCredits: await countQrCredits(userId),
  });
});

router.post('/qr-code/checkout', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  if (await isQrFreeFor(userId)) return res.status(409).json({ message: 'QR codes are free for you right now.' });

  // Never accepts a client-supplied price.
  const reusable = await findReusablePendingOrder(userId, 'QR_CODE', QR_CREDIT_UNUSED, QR_PRICE_TETRI);
  if (reusable) return res.json({ paymentId: reusable.id, redirectUrl: reusable.redirectUrl });

  const payment = await prisma.bogPayment.create({
    data: {
      bogOrderId: `pending-${crypto.randomUUID()}`, userId, purpose: 'QR_CODE', paymentModel: paymentModelForPurpose('QR_CODE'),
      referenceId: QR_CREDIT_UNUSED, amount: QR_PRICE_TETRI, currency: 'GEL', status: 'PENDING',
    },
  });
  const { successRedirectUrl, failRedirectUrl } = resultRedirects(payment.id, req);
  const order = await createBogOrderOrRespond(res, {
    externalOrderId: payment.id, amount: QR_PRICE_TETRI, currency: 'GEL', basketItemName: 'CDC LEGO QR code',
    callbackUrl: CALLBACK_URL, successRedirectUrl, failRedirectUrl, lang: checkoutLang(req),
  });
  if (!order) return;
  await prisma.bogPayment.update({ where: { id: payment.id }, data: { bogOrderId: order.bogOrderId, redirectUrl: order.redirectUrl } });
  res.status(201).json({ paymentId: payment.id, redirectUrl: order.redirectUrl });
});

router.post('/qr-code/consume', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  if (await isQrFreeFor(userId)) return res.json({ allowed: true, reason: 'FREE' });

  if (!(await consumeQrCredit(userId))) {
    return res.status(402).json({ allowed: false, code: 'PAYMENT_REQUIRED', priceTetri: QR_PRICE_TETRI, message: 'Payment of 1 GEL is required to download this QR code.' });
  }
  res.json({ allowed: true, reason: 'PAID_CREDIT', remaining: await countQrCredits(userId) });
});

export default router;
