/**
 * LEGO QR generator billing: status (plan, daily use, upload limits), the public promo state, BOG checkout of a plan (monthly
 * 29 GEL / annual 249 GEL) and spending a code. Freemium: link codes are always free (daily limit); until the promo cutoff
 * (env LEGO_QR_PROMO_UNTIL, services/payments/qrPromo.ts) every code is; after it a photo, document, video or Photos -> PDF code
 * needs a plan. Rules, prices and the atomic spend live in services/payments/qrCodeAccess.ts. (`/consume` keeps its old path
 * so an already open page keeps working; its body { kind } is optional for the same reason.)
 *   GET  /qr-code/status    signed in: the account's billing state
 *   GET  /qr-code/promo     public: { active, endsAt } for the tool page's badge before sign-in (follows the env, no deploy needed)
 *   POST /qr-code/checkout  { plan: 'monthly' | 'annual' }
 *   POST /qr-code/consume   { kind?: 'link' | 'image' | 'pdf' | 'document' | 'video' }
 */
import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireApproved, requireNotBannedOrDeleted } from '../../middleware/auth';
import { paymentModelForPurpose } from '../../services/payments/paymentModel';
import { QR_PLANS, getQrAccessStatus, isQrPlanKey, issueQrCode } from '../../services/payments/qrCodeAccess';
import { isQrPromoActive, qrPromoEndsAt } from '../../services/payments/qrPromo';
import { qrConsumeSchema } from '../../schemas/qrSchemas';
import { qrTierOf, qrUploadLimits } from '../../services/qrUploads/qrLimits';
import { usedQrBytes } from '../../services/qrUploads/qrUploadRecords';
import { qrTrafficUsed } from '../../services/qrUploads/qrTraffic';
import { checkoutRateLimit, CALLBACK_URL, checkoutLang, createBogOrderOrRespond, findReusablePendingOrder, resultRedirects } from './shared';

const router = Router();

const plansForClient = () => Object.entries(QR_PLANS).map(([key, p]) => ({ key, priceTetri: p.priceTetri, days: p.days }));

router.get('/qr-code/status', authenticate, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const [s, tier, storedBytes, trafficBytes] = await Promise.all([getQrAccessStatus(userId), qrTierOf(userId), usedQrBytes(userId), qrTrafficUsed(userId)]);
  const limits = qrUploadLimits(tier);
  res.json({
    isAdmin: s.isAdmin,
    plan: { active: s.plan.active, planKey: s.plan.planKey, expiresAt: s.plan.expiresAt?.toISOString() ?? null },
    daily: s.daily,
    promo: { active: s.promo.active, endsAt: s.promo.endsAt.toISOString() },
    plans: plansForClient(),
    // Upload and traffic limits of the account's tier right now (services/qrUploads/qrLimits.ts; a free account after the promo: no
    // upload kind at all, so the tool locks those tabs), shown next to the uploader.
    uploads: { tier, maxMb: limits.maxMb, quotaBytes: limits.quotaBytes, usedBytes: storedBytes, pdfImages: limits.pdfImages },
    traffic: { limitBytes: limits.trafficBytesPerMonth, usedBytes: trafficBytes },
  });
});

router.get('/qr-code/promo', (_req: Request, res: Response) => {
  const now = new Date();
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ active: isQrPromoActive(now), endsAt: qrPromoEndsAt().toISOString() });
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
  const body = qrConsumeSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ message: 'Unknown QR code kind.' });
  const result = await issueQrCode(req.user!.id, body.data.kind ?? null);
  if (result.allowed) {
    const s = await getQrAccessStatus(req.user!.id);
    return res.json({ allowed: true, reason: result.reason, dailyRemaining: s.daily.remaining });
  }
  if (result.code === 'DAILY_LIMIT') {
    return res.status(429).json({ allowed: false, code: 'DAILY_LIMIT', message: 'Daily limit of 50 QR codes reached. Try again tomorrow.' });
  }
  res.status(402).json({ allowed: false, code: 'PAYMENT_REQUIRED', plans: plansForClient(), message: 'Photo, document, video and PDF QR codes are part of the paid plan. Link QR codes stay free.' });
});

export default router;
