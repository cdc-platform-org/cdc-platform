/**
 * LEGO QR generator billing: status (free codes left, plan, daily use), BOG checkout of a plan (monthly 29 GEL / annual 249 GEL)
 * and spending a code. Every account has 5 free codes; after that a plan is needed. Until 31 March 2027 every code is free (promo,
 * services/payments/qrPromo.ts). Rules, prices and the atomic spend live in services/payments/qrCodeAccess.ts. (`/consume` keeps its old path so an already open page keeps working.)
 */
import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireApproved, requireNotBannedOrDeleted } from '../../middleware/auth';
import { paymentModelForPurpose } from '../../services/payments/paymentModel';
import { QR_PLANS, getQrAccessStatus, isQrPlanKey, issueQrCode } from '../../services/payments/qrCodeAccess';
import { QR_TIER_LIMITS, qrTierOf } from '../../services/qrUploads/qrLimits';
import { usedQrBytes } from '../../services/qrUploads/qrUploadRecords';
import { qrTrafficUsed } from '../../services/qrUploads/qrTraffic';
import { checkoutRateLimit, CALLBACK_URL, checkoutLang, createBogOrderOrRespond, findReusablePendingOrder, resultRedirects } from './shared';

const router = Router();

const plansForClient = () => Object.entries(QR_PLANS).map(([key, p]) => ({ key, priceTetri: p.priceTetri, days: p.days }));

router.get('/qr-code/status', authenticate, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const [s, tier, storedBytes, trafficBytes] = await Promise.all([getQrAccessStatus(userId), qrTierOf(userId), usedQrBytes(userId), qrTrafficUsed(userId)]);
  const limits = QR_TIER_LIMITS[tier];
  res.json({
    isAdmin: s.isAdmin,
    freeCodes: s.free,
    plan: { active: s.plan.active, planKey: s.plan.planKey, expiresAt: s.plan.expiresAt?.toISOString() ?? null },
    daily: s.daily,
    promo: { active: s.promo.active, endsAt: s.promo.endsAt.toISOString() },
    plans: plansForClient(),
    // Upload and traffic limits of the account's tier (services/qrUploads/qrLimits.ts), shown next to the uploader.
    uploads: { tier, maxMb: limits.maxMb, quotaBytes: limits.quotaBytes, usedBytes: storedBytes, pdfImages: limits.pdfImages },
    traffic: { limitBytes: limits.trafficBytesPerMonth, usedBytes: trafficBytes },
  });
});

router.post('/qr-code/checkout', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const planKey = req.body?.plan;
  if (!isQrPlanKey(planKey)) return res.status(400).json({ message: 'Choose the monthly or the annual plan.' });
  const plan = QR_PLANS[planKey];
  if ((await getQrAccessStatus(userId)).isAdmin) return res.status(409).json({ message: 'QR codes are free for platform admins.' });

  // Never accepts a client-supplied price.
  const reusable = await findReusablePendingOrder(userId, 'QR_CODE', plan.referenceId, plan.priceTetri);
  if (reusable) return res.json({ paymentId: reusable.id, redirectUrl: reusable.redirectUrl });

  const payment = await prisma.bogPayment.create({
    data: {
      bogOrderId: `pending-${crypto.randomUUID()}`, userId, purpose: 'QR_CODE', paymentModel: paymentModelForPurpose('QR_CODE'),
      referenceId: plan.referenceId, amount: plan.priceTetri, currency: 'GEL', status: 'PENDING',
    },
  });
  const { successRedirectUrl, failRedirectUrl } = resultRedirects(payment.id, req);
  const order = await createBogOrderOrRespond(res, {
    externalOrderId: payment.id, amount: plan.priceTetri, currency: 'GEL', basketItemName: plan.basketName,
    callbackUrl: CALLBACK_URL, successRedirectUrl, failRedirectUrl, lang: checkoutLang(req),
  });
  if (!order) return;
  await prisma.bogPayment.update({ where: { id: payment.id }, data: { bogOrderId: order.bogOrderId, redirectUrl: order.redirectUrl } });
  res.status(201).json({ paymentId: payment.id, redirectUrl: order.redirectUrl });
});

router.post('/qr-code/consume', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const result = await issueQrCode(req.user!.id);
  if (result.allowed) {
    const s = await getQrAccessStatus(req.user!.id);
    return res.json({ allowed: true, reason: result.reason, freeRemaining: s.free.remaining, dailyRemaining: s.daily.remaining });
  }
  if (result.code === 'DAILY_LIMIT') {
    return res.status(429).json({ allowed: false, code: 'DAILY_LIMIT', message: 'Daily limit of 50 QR codes reached. Try again tomorrow.' });
  }
  res.status(402).json({ allowed: false, code: 'PAYMENT_REQUIRED', plans: plansForClient(), message: 'The 5 free QR codes are used. Choose a plan to make more.' });
});

export default router;
