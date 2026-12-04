/**
 * BOG checkout for the learning passes (7-day pass for one course, 30-day pass for every course; manual purchase, no auto-renew).
 * Mounted inside /api/payments (routes/payments/index.ts):
 *   GET  /learning-pass/offers    public: the two passes with their server-side price and period (for the pricing screens)
 *   POST /checkout/learning-pass  { kind, courseId? } -> { paymentId, redirectUrl }
 * The price and the period come ONLY from config/learningPassCatalog.ts - never from the request. No promo codes or gift cards (owner
 * decision for the first version): a clean BOG payment. Fulfilment: services/payments/learningPassFulfillment.ts (called from bogCallback.ts).
 */
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireApproved } from '../../middleware/auth';
import { LEARNING_PASS_CATALOG, LEARNING_PASS_KINDS, passReference } from '../../config/learningPassCatalog';
import { paymentModelForPurpose } from '../../services/payments/paymentModel';
import { checkoutRateLimit, CALLBACK_URL, checkoutLang, resultRedirects, findReusablePendingOrder, createBogOrderOrRespond } from './shared';

const router = Router();

const checkoutSchema = z.object({ kind: z.enum(['PAYG_7_DAY', 'MONTHLY_30_DAY']), courseId: z.string().uuid().nullish() });

router.get('/learning-pass/offers', (_req: Request, res: Response) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ data: LEARNING_PASS_KINDS.map((kind) => ({ kind, priceMinor: LEARNING_PASS_CATALOG[kind].priceMinor, priceGel: LEARNING_PASS_CATALOG[kind].priceMinor / 100, days: LEARNING_PASS_CATALOG[kind].days, needsCourse: LEARNING_PASS_CATALOG[kind].needsCourse })) });
});

router.post('/checkout/learning-pass', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const parsed = checkoutSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const { kind } = parsed.data;
  const entry = LEARNING_PASS_CATALOG[kind];
  const courseId = parsed.data.courseId ?? null;
  if (entry.needsCourse && !courseId) return res.status(400).json({ message: 'Choose the course this pass is for.', code: 'COURSE_REQUIRED' });
  if (!entry.needsCourse && courseId) return res.status(400).json({ message: 'The monthly pass is not tied to one course.', code: 'COURSE_NOT_ALLOWED' });

  if (courseId) {
    const course = await prisma.course.findUnique({ where: { id: courseId }, select: { status: true } });
    if (!course || course.status !== 'PUBLISHED') return res.status(404).json({ message: 'This course is not available.', code: 'COURSE_NOT_FOUND' });
    // Someone who already owns the course (a purchase or an admin grant) needs no pass for it.
    const owned = await prisma.courseEnrollment.findUnique({ where: { userId_courseId: { userId: req.user!.id, courseId } }, select: { id: true } });
    if (owned) return res.json({ included: true, enrolled: true, redirectUrl: null });
  }

  const reference = passReference(kind, courseId);
  const amount = entry.priceMinor;
  const reusable = await findReusablePendingOrder(req.user!.id, 'LEARNING_PASS', reference, amount, null);
  if (reusable) return res.json({ paymentId: reusable.id, redirectUrl: reusable.redirectUrl });

  const payment = await prisma.bogPayment.create({ data: {
    bogOrderId: `pending-${crypto.randomUUID()}`, userId: req.user!.id, purpose: 'LEARNING_PASS', paymentModel: paymentModelForPurpose('LEARNING_PASS'),
    referenceId: reference, amount, currency: 'GEL', status: 'PENDING',
  } });
  const { successRedirectUrl, failRedirectUrl } = resultRedirects(payment.id, req);
  const order = await createBogOrderOrRespond(res, { externalOrderId: payment.id, amount, currency: 'GEL', basketItemName: `CDC learning pass — ${entry.days} days`, callbackUrl: CALLBACK_URL, successRedirectUrl, failRedirectUrl, lang: checkoutLang(req) });
  if (!order) return;
  await prisma.bogPayment.update({ where: { id: payment.id }, data: { bogOrderId: order.bogOrderId, redirectUrl: order.redirectUrl } });
  res.status(201).json({ paymentId: payment.id, redirectUrl: order.redirectUrl });
});

export default router;
