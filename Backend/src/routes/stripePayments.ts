/**
 * Express router mounted at `/api/payments/stripe` (see server.ts).
 * Endpoints:
 *   GET  /config (public: is Stripe enabled)
 *   POST /checkout/course/:courseId
 *   POST /checkout/live-training/:id
 *   POST /checkout/english-tutor
 *   POST /checkout/mentorship
 *   POST /checkout/gig/:gigId
 *   POST /checkout/product/:productId
 *   POST /webhook
 *   GET /status/:paymentId
 */
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import * as Sentry from '@sentry/node';
import Stripe from 'stripe';
import { prisma } from '../lib/prisma';
import { Prisma, PromoCode } from '@prisma/client';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { checkoutMentorshipSchema } from '../schemas/paymentSchemas';
import { checkoutGiftCardSchema } from '../schemas/giftCardSchemas';
import { cancelGiftCardPurchase, claimGiftCardPurchase, createPendingGiftCard, deliverDueGiftCard, giftCardAmountTetri, releasePromoUse } from '../services/payments/giftCardService';
import {
  createStripeCheckoutSession,
  getStripeCheckoutSession,
  constructStripeWebhookEvent,
  StripeNotConfiguredError,
  isStripeReady,
} from '../services/payments/stripePaymentService';
import { STRIPE_GEL_TO_USD_RATE, STRIPE_GEL_TO_EUR_RATE } from '../utils/env';
import { captureEscrow } from '../services/payments/escrowService';
import { completeProductPurchase } from '../services/marketplace/productSaleService';
import { completeCoursePurchase } from '../services/learning/courseSaleService';
import { paymentModelForPurpose } from '../services/payments/paymentModel';
import { getCurrentPrice } from '../services/learning/coursePricing';
import { getCurrentProductPrice } from '../services/marketplace/productPricing';
import { applyPromoToCheckout, quotePromoToCheckout, PromoCodeError, rejectGiftCardCode } from '../services/payments/couponService';
import { assertSlotAvailable, SlotUnavailableError, DEFAULT_SESSION_MINUTES } from '../services/learning/mentorAvailabilityService';
import { createMentorshipCalendarEvent } from '../services/integrations/googleCalendarService';
import { captureMentorshipEscrow } from '../services/payments/mentorshipEscrowService';
import { sendMentorshipBookingEmails } from '../services/integrations/emailService';
import { notifyCourseEnrollment } from '../services/learning/courseEnrollmentNotification';
import { completeLiveTrainingPurchase, notifyLiveTrainingEnrollment } from '../services/learning/liveTrainingSaleService';
import { getCurrentLiveTrainingPrice } from '../services/learning/liveTrainingPricing';
import { reserveLearningCheckout } from '../services/payments/learningCheckoutService';
import { isLiveTrainingEnded, LIVE_TRAINING_ENDED_MESSAGE } from '../services/learning/liveTrainingSchedule';
import { completeLearningPayment } from '../services/payments/learningPaymentFulfillment';
import { completeTutorSubscriptionPurchase, TUTOR_SUBSCRIPTION_PRICE_GEL } from '../services/educator/englishTutorSubscriptionService';

// ============================================================
// Stripe Checkout routes — the international-currency (USD/EUR) sibling of
// routes/payments/ (BOG, GEL/ka). Deliberately a SEPARATE router/table/
// fulfillment function rather than widening the BOG code path: this app has
// no automated test coverage on payments, so the lower-risk choice here is
// duplication over refactoring code real users already depend on. Mounted
// at /api/payments/stripe (see server.ts) so both gateways still share the
// /api/payments/* namespace their frontend callers expect.
// ============================================================

const router = Router();

const FRONTEND_URL = process.env.FRONTEND_URL || 'https://cdc.org.ge';

// Same sizing/reasoning as payments.ts's checkoutRateLimit — a separate
// instance (not shared/imported) since it's simpler than exporting rate
// limiter state across router modules, and the two gateways' checkout
// buttons aren't meant to share one throttle bucket anyway.
const checkoutRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: 'Too many checkout attempts. Please wait a moment and try again.',
});

type StripePurpose = 'COURSE' | 'MENTORSHIP' | 'GIG_ESCROW_FUNDING' | 'PRODUCT' | 'LIVE_TRAINING' | 'ENGLISH_TUTOR_SUBSCRIPTION' | 'GIFT_CARD';
type StripeCurrency = 'USD' | 'EUR';

function resultRedirects(paymentId: string) {
  return {
    successUrl: `${FRONTEND_URL}/payments/stripe/result?paymentId=${paymentId}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${FRONTEND_URL}/payments/stripe/result?paymentId=${paymentId}&status=cancelled`,
  };
}

// Client-selectable, restricted to the two currencies this integration
// supports — anything else falls back to USD rather than erroring, mirroring
// sanitizeBogLang's "never let a malformed hint break checkout" posture.
function checkoutCurrency(req: Request): StripeCurrency {
  return req.body?.currency === 'eur' || req.body?.currency === 'EUR' ? 'EUR' : 'USD';
}

function convertGelToStripeMinorUnits(amountGel: number, currency: StripeCurrency): number {
  const rate = currency === 'EUR' ? STRIPE_GEL_TO_EUR_RATE : STRIPE_GEL_TO_USD_RATE;
  return Math.round(amountGel * rate);
}

const PENDING_ORDER_REUSE_WINDOW_MS = 15 * 60 * 1000;
// Stripe requires at least 30 minutes; one extra minute allows for network
// transit. Expiry releases a learning seat once the webhook or sweep confirms
// it, instead of leaving abandoned reservations open for Stripe's 24h default.
const LEARNING_CHECKOUT_EXPIRY_SECONDS = 31 * 60;

async function findReusablePendingOrder(userId: string, purpose: StripePurpose, referenceId: string, expectedAmountGel?: number, expectedCurrency?: StripeCurrency, expectedPromoId?: string | null) {
  const existing = await prisma.stripePayment.findFirst({
    where: { userId, purpose, referenceId, status: 'PENDING' },
    orderBy: { createdAt: 'desc' },
  });
  const learningOrder = purpose === 'COURSE' || purpose === 'LIVE_TRAINING';
  if (existing && existing.checkoutUrl && (learningOrder || Date.now() - existing.createdAt.getTime() < PENDING_ORDER_REUSE_WINDOW_MS)) {
    if (expectedAmountGel !== undefined && existing.amountGel !== expectedAmountGel) return null;
    if (expectedCurrency !== undefined && (existing.currency !== expectedCurrency || existing.amount !== convertGelToStripeMinorUnits(expectedAmountGel!, expectedCurrency))) return null;
    if (expectedPromoId !== undefined && existing.promoCodeId !== expectedPromoId) return null;
    return existing;
  }
  return null;
}

async function createStripeSessionOrRespond(
  res: Response,
  params: Parameters<typeof createStripeCheckoutSession>[0],
  // Runs BEFORE the error response is sent, so a client that sees 502 can rely on the cleanup already being committed.
  cleanupOnFailure?: () => Promise<void>
): Promise<ReturnType<typeof createStripeCheckoutSession> extends Promise<infer T> ? T | null : never> {
  try {
    return await createStripeCheckoutSession(params);
  } catch (err) {
    console.error('[stripe] createStripeCheckoutSession failed:', err instanceof Error ? err.message : err);
    if (cleanupOnFailure) await cleanupOnFailure();
    if (err instanceof StripeNotConfiguredError) {
      res.status(501).json({ message: err.message });
    } else {
      res.status(502).json({ message: err instanceof Error ? err.message : 'Payment gateway request failed.' });
    }
    return null as any;
  }
}

// ============================================================
// PUBLIC CONFIG — lets checkout pages show the "international card (USD)"
// option only when Stripe is really configured. Without it the frontend
// would offer USD and then silently fall back to BOG/GEL on the 501.
// Exposes a boolean and the manual FX rates only, never a key.
// ============================================================
router.get('/config', async (_req: Request, res: Response) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    enabled: await isStripeReady(),
    currencies: ['USD', 'EUR'],
    gelToUsd: STRIPE_GEL_TO_USD_RATE,
    gelToEur: STRIPE_GEL_TO_EUR_RATE,
  });
});

// ============================================================
// CHECKOUT — COURSE
// ============================================================
router.post('/checkout/course/:courseId', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const course = await prisma.course.findUnique({ where: { id: req.params.courseId } });
  if (!course || course.status !== 'PUBLISHED') return res.status(404).json({ message: 'Course not found.' });
  const existingEnrollment = await prisma.courseEnrollment.findUnique({
    where: { userId_courseId: { userId: req.user!.id, courseId: course.id } },
  });
  if (existingEnrollment) return res.status(400).json({ message: 'You are already enrolled in this course.' });
  if (course.maxCapacity != null) {
    const enrolledCount = await prisma.courseEnrollment.count({ where: { courseId: course.id } });
    if (enrolledCount >= course.maxCapacity) return res.status(409).json({ message: 'This course is full.' });
  }

  let chargeAmountGel = getCurrentPrice(course);
  // Admin/manager/moderator test-mode bypass — same posture as routes/
  // payments.ts's identical BOG-side bypass: unconditional for any
  // admin-team account, gated on the DB's adminRole, never a client flag.
  const requesterAdminRole = (await prisma.user.findUnique({ where: { id: req.user!.id }, select: { adminRole: true } }))?.adminRole;
  if (requesterAdminRole) chargeAmountGel = 0;
  const rawPromoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode : null;
  let appliedPromo: PromoCode | null = null;
  if (rawPromoCode && chargeAmountGel > 0) {
    try {
      await rejectGiftCardCode(rawPromoCode);
      const applied = await quotePromoToCheckout(rawPromoCode, 'COURSE', course.id, chargeAmountGel);
      chargeAmountGel = applied.chargeAmount;
      appliedPromo = applied.appliedPromo;
    } catch (err) {
      if (err instanceof PromoCodeError) return res.status(400).json({ message: err.message });
      throw err;
    }
  }



  const currency = checkoutCurrency(req);
  const reusable = await findReusablePendingOrder(req.user!.id, 'COURSE', course.id, chargeAmountGel, currency, appliedPromo?.id ?? null);
  if (reusable) return res.status(200).json({ paymentId: reusable.id, redirectUrl: reusable.checkoutUrl });

  if (chargeAmountGel <= 0) {
    const freeResult = await reserveLearningCheckout({ userId: req.user!.id, purpose: 'COURSE', referenceId: course.id, gateway: 'STRIPE', amount: chargeAmountGel, promo: appliedPromo }, async (tx) => {
      const freePayment = await tx.stripePayment.create({
      data: {
        stripeSessionId: `promo-${crypto.randomUUID()}`,
        userId: req.user!.id,
        purpose: 'COURSE',
        paymentModel: paymentModelForPurpose('COURSE'),
        referenceId: course.id,
        amount: 0,
        amountGel: chargeAmountGel,
        currency: 'USD',
        status: 'COMPLETED',
        completedAt: new Date(),
        promoCodeId: appliedPromo?.id ?? null,
      },
    });
    const { isNewEnrollment } = await completeCoursePurchase({ userId: req.user!.id, courseId: course.id, amount: chargeAmountGel }, tx);
      return { freePayment, isNewEnrollment };
    });
    const { freePayment, isNewEnrollment } = freeResult;
    if (isNewEnrollment) await notifyCourseEnrollment(req.user!.id, course).catch((err) => console.error('[stripe] enrollment notification failed:', err));
    return res.status(201).json({ paymentId: freePayment.id, redirectUrl: null, enrolled: true });
  }

  const amount = convertGelToStripeMinorUnits(chargeAmountGel, currency);
  const stripePayment = await reserveLearningCheckout({ userId: req.user!.id, purpose: 'COURSE', referenceId: course.id, gateway: 'STRIPE', amount: chargeAmountGel, promo: appliedPromo }, async (tx) => tx.stripePayment.create({
    data: {
      stripeSessionId: `pending-${crypto.randomUUID()}`,
      userId: req.user!.id,
      purpose: 'COURSE',
      paymentModel: paymentModelForPurpose('COURSE'),
      referenceId: course.id,
      amount,
      amountGel: chargeAmountGel,
      currency,
      status: 'PENDING',
      promoCodeId: appliedPromo?.id ?? null,
    },
  }));
  const { successUrl, cancelUrl } = resultRedirects(stripePayment.id);
  const session = await createStripeSessionOrRespond(res, {
    externalOrderId: stripePayment.id,
    amount,
    currency: currency.toLowerCase() as 'usd' | 'eur',
    productName: course.title,
    successUrl,
    cancelUrl,
    customerEmail: req.user!.email,
    expiresAt: Math.floor(Date.now() / 1000) + LEARNING_CHECKOUT_EXPIRY_SECONDS,
  });
  if (!session) return;
  const updated = await prisma.stripePayment.update({
    where: { id: stripePayment.id },
    data: { stripeSessionId: session.stripeSessionId, checkoutUrl: session.checkoutUrl },
  });
  res.status(201).json({ paymentId: updated.id, redirectUrl: session.checkoutUrl });
});

// ============================================================
// CHECKOUT — LIVE TRAINING
// International-currency counterpart to payments.ts's /checkout/live-training
// — see that route's own comment for why this exists (closing the "enroll
// grants a paid seat for free" bug). Same shape as CHECKOUT — COURSE above
// otherwise, including promo-code support.
// ============================================================
router.post('/checkout/live-training/:id', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const training = await prisma.liveTraining.findFirst({
    where: { id: req.params.id, published: true },
    include: { _count: { select: { leads: true, enrollments: { where: { status: { not: 'CANCELLED' } } } } } },
  });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });
  if (isLiveTrainingEnded(training)) return res.status(409).json({ message: LIVE_TRAINING_ENDED_MESSAGE });
  if (!training.price || training.price <= 0) {
    return res.status(400).json({ message: 'This training is free — enroll directly instead of checking out.' });
  }

  const existingEnrollment = await prisma.liveTrainingEnrollment.findUnique({
    where: { userId_liveTrainingId: { userId: req.user!.id, liveTrainingId: training.id } },
  });
  if (existingEnrollment && existingEnrollment.status !== 'CANCELLED') {
    return res.status(400).json({ message: 'You are already enrolled in this training.' });
  }
  if (training._count.leads + training._count.enrollments >= training.maxCapacity) {
    return res.status(409).json({ message: 'This training is fully booked.' });
  }


  let chargeAmountGel = getCurrentLiveTrainingPrice(training) ?? 0;

  const rawPromoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode : null;
  let appliedPromo: PromoCode | null = null;
  if (rawPromoCode && chargeAmountGel > 0) {
    try {
      await rejectGiftCardCode(rawPromoCode);
      const applied = await quotePromoToCheckout(rawPromoCode, 'LIVE_TRAINING', training.id, chargeAmountGel);
      chargeAmountGel = applied.chargeAmount;
      appliedPromo = applied.appliedPromo;
    } catch (err) {
      if (err instanceof PromoCodeError) return res.status(400).json({ message: err.message });
      throw err;
    }
  }

  const currency = checkoutCurrency(req);
  const reusable = await findReusablePendingOrder(req.user!.id, 'LIVE_TRAINING', training.id, chargeAmountGel, currency, appliedPromo?.id ?? null);
  if (reusable) return res.status(200).json({ paymentId: reusable.id, redirectUrl: reusable.checkoutUrl });

  if (chargeAmountGel <= 0) {
    const freeResult = await reserveLearningCheckout({ userId: req.user!.id, purpose: 'LIVE_TRAINING', referenceId: training.id, gateway: 'STRIPE', amount: chargeAmountGel, promo: appliedPromo }, async (tx) => {
      const freePayment = await tx.stripePayment.create({
      data: {
        stripeSessionId: `free-${crypto.randomUUID()}`,
        userId: req.user!.id,
        purpose: 'LIVE_TRAINING',
        paymentModel: paymentModelForPurpose('LIVE_TRAINING'),
        referenceId: training.id,
        amount: 0,
        amountGel: 0,
        currency: 'USD',
        status: 'COMPLETED',
        completedAt: new Date(),
        promoCodeId: appliedPromo?.id ?? null,
      },
    });
    const fulfillment = await completeLiveTrainingPurchase({ userId: req.user!.id, liveTrainingId: training.id }, tx);
      return { freePayment, fulfillment };
    });
    const { freePayment, fulfillment } = freeResult;
    if (fulfillment.isNewEnrollment && fulfillment.liveTraining) notifyLiveTrainingEnrollment(req.user!.id, fulfillment.liveTraining);
    return res.status(201).json({ paymentId: freePayment.id, redirectUrl: null, enrolled: true });
  }

  const amount = convertGelToStripeMinorUnits(chargeAmountGel, currency);
  const stripePayment = await reserveLearningCheckout({ userId: req.user!.id, purpose: 'LIVE_TRAINING', referenceId: training.id, gateway: 'STRIPE', amount: chargeAmountGel, promo: appliedPromo }, async (tx) => tx.stripePayment.create({
    data: {
      stripeSessionId: `pending-${crypto.randomUUID()}`,
      userId: req.user!.id,
      purpose: 'LIVE_TRAINING',
      paymentModel: paymentModelForPurpose('LIVE_TRAINING'),
      referenceId: training.id,
      amount,
      amountGel: chargeAmountGel,
      currency,
      status: 'PENDING',
      promoCodeId: appliedPromo?.id ?? null,
    },
  }));
  const { successUrl, cancelUrl } = resultRedirects(stripePayment.id);
  const session = await createStripeSessionOrRespond(res, {
    externalOrderId: stripePayment.id,
    amount,
    currency: currency.toLowerCase() as 'usd' | 'eur',
    productName: training.title,
    successUrl,
    cancelUrl,
    customerEmail: req.user!.email,
    expiresAt: Math.floor(Date.now() / 1000) + LEARNING_CHECKOUT_EXPIRY_SECONDS,
  });
  if (!session) return;
  const updated = await prisma.stripePayment.update({
    where: { id: stripePayment.id },
    data: { stripeSessionId: session.stripeSessionId, checkoutUrl: session.checkoutUrl },
  });
  res.status(201).json({ paymentId: updated.id, redirectUrl: session.checkoutUrl });
});

// ============================================================
// CHECKOUT — ENGLISH TUTOR (IMIAKO) SUBSCRIPTION
// International-currency counterpart to payments.ts's /checkout/english-tutor
// — see that route's own comment.
// ============================================================
router.post('/checkout/english-tutor', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const reusable = await findReusablePendingOrder(req.user!.id, 'ENGLISH_TUTOR_SUBSCRIPTION', req.user!.id);
  if (reusable) return res.status(200).json({ paymentId: reusable.id, redirectUrl: reusable.checkoutUrl });

  const requesterAdminRole = (await prisma.user.findUnique({ where: { id: req.user!.id }, select: { adminRole: true } }))?.adminRole;
  let chargeAmountGel = requesterAdminRole ? 0 : TUTOR_SUBSCRIPTION_PRICE_GEL;

  const rawPromoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode : null;
  let appliedPromo: { id: string } | null = null;
  if (rawPromoCode && chargeAmountGel > 0) {
    try {
      await rejectGiftCardCode(rawPromoCode);
      const applied = await applyPromoToCheckout(rawPromoCode, 'AI_TOOL', 'english-tutor', chargeAmountGel);
      chargeAmountGel = applied.chargeAmount;
      appliedPromo = applied.appliedPromo;
    } catch (err) {
      if (err instanceof PromoCodeError) return res.status(400).json({ message: err.message });
      throw err;
    }
  }

  if (chargeAmountGel <= 0) {
    const freePayment = await prisma.stripePayment.create({
      data: {
        stripeSessionId: `admin-test-${crypto.randomUUID()}`,
        userId: req.user!.id,
        purpose: 'ENGLISH_TUTOR_SUBSCRIPTION',
        paymentModel: paymentModelForPurpose('ENGLISH_TUTOR_SUBSCRIPTION'),
        referenceId: req.user!.id,
        amount: 0,
        amountGel: 0,
        currency: 'USD',
        status: 'COMPLETED',
        completedAt: new Date(),
        promoCodeId: appliedPromo?.id ?? null,
      },
    });
    await completeTutorSubscriptionPurchase(req.user!.id);
    return res.status(201).json({ paymentId: freePayment.id, redirectUrl: null, enrolled: true });
  }

  const currency = checkoutCurrency(req);
  const amount = convertGelToStripeMinorUnits(chargeAmountGel, currency);
  const stripePayment = await prisma.stripePayment.create({
    data: {
      stripeSessionId: `pending-${crypto.randomUUID()}`,
      userId: req.user!.id,
      purpose: 'ENGLISH_TUTOR_SUBSCRIPTION',
      paymentModel: paymentModelForPurpose('ENGLISH_TUTOR_SUBSCRIPTION'),
      referenceId: req.user!.id,
      amount,
      amountGel: chargeAmountGel,
      currency,
      status: 'PENDING',
      promoCodeId: appliedPromo?.id ?? null,
    },
  });
  const { successUrl, cancelUrl } = resultRedirects(stripePayment.id);
  const session = await createStripeSessionOrRespond(res, {
    externalOrderId: stripePayment.id,
    amount,
    currency: currency.toLowerCase() as 'usd' | 'eur',
    productName: 'English Language Mentor (1 month)',
    successUrl,
    cancelUrl,
    customerEmail: req.user!.email,
  });
  if (!session) return;
  const updated = await prisma.stripePayment.update({
    where: { id: stripePayment.id },
    data: { stripeSessionId: session.stripeSessionId, checkoutUrl: session.checkoutUrl },
  });
  res.status(201).json({ paymentId: updated.id, redirectUrl: session.checkoutUrl });
});

// Same Serializable-transaction-with-one-retry shape as payments.ts's
// createMentorshipCheckoutRecords, and for the same reason — the
// availability check and the booking INSERT must be atomic against each
// other, or two concurrent Stripe checkouts for the same mentor/time can
// both pass assertSlotAvailable and both create a booking.
async function createMentorshipCheckoutRecordsStripe(params: {
  mentorId: string;
  studentId: string;
  scheduledAt: Date;
  amount: number;
  amountGel: number;
  currency: string;
  studentPhone: string;
  consultationDescription?: string;
}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          await assertSlotAvailable(params.mentorId, params.scheduledAt, undefined, tx);
          const stripePayment = await tx.stripePayment.create({
            data: {
              stripeSessionId: `pending-${crypto.randomUUID()}`,
              userId: params.studentId,
              purpose: 'MENTORSHIP',
              paymentModel: paymentModelForPurpose('MENTORSHIP'),
              referenceId: params.mentorId,
              amount: params.amount,
              amountGel: params.amountGel,
              currency: params.currency,
              status: 'PENDING',
            },
          });
          const booking = await tx.mentorshipBooking.create({
            data: {
              stripePaymentId: stripePayment.id,
              mentorId: params.mentorId,
              studentId: params.studentId,
              scheduledAt: params.scheduledAt,
              studentPhone: params.studentPhone,
              consultationDescription: params.consultationDescription || null,
            },
          });
          return { stripePayment, booking };
        },
        { isolationLevel: 'Serializable' }
      );
    } catch (err) {
      if (err instanceof SlotUnavailableError) throw err;
      const isSerializationConflict = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034';
      if (isSerializationConflict && attempt === 0) continue;
      if (isSerializationConflict) {
        throw new SlotUnavailableError('This time slot was just booked by someone else. Please pick another.');
      }
      throw err;
    }
  }
  throw new SlotUnavailableError('This time slot was just booked by someone else. Please pick another.');
}

// ============================================================
// CHECKOUT — MENTORSHIP SESSION
// ============================================================
router.post('/checkout/mentorship', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const result = checkoutMentorshipSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const mentor = await prisma.user.findUnique({ where: { id: result.data.mentorId } });
  if (!mentor || mentor.role !== 'Mentor') return res.status(404).json({ message: 'Mentor not found.' });
  if (!mentor.mentorHourlyRate || mentor.mentorHourlyRate <= 0) {
    return res.status(400).json({ message: 'This mentor does not have a session rate configured yet.' });
  }

  const scheduledAt = new Date(result.data.scheduledAt);
  const currency = checkoutCurrency(req);
  const amount = convertGelToStripeMinorUnits(mentor.mentorHourlyRate, currency);

  let stripePayment, booking;
  try {
    ({ stripePayment, booking } = await createMentorshipCheckoutRecordsStripe({
      mentorId: mentor.id,
      studentId: req.user!.id,
      scheduledAt,
      amount,
      amountGel: mentor.mentorHourlyRate,
      currency,
      studentPhone: result.data.studentPhone,
      consultationDescription: result.data.consultationDescription,
    }));
  } catch (err) {
    if (err instanceof SlotUnavailableError) return res.status(400).json({ message: err.message });
    throw err;
  }
  await prisma.mentorBookingHistory.create({
    data: { bookingId: booking.id, action: 'CREATED', performedById: req.user!.id, newScheduledAt: scheduledAt },
  });
  const { successUrl, cancelUrl } = resultRedirects(stripePayment.id);
  const session = await createStripeSessionOrRespond(res, {
    externalOrderId: stripePayment.id,
    amount,
    currency: currency.toLowerCase() as 'usd' | 'eur',
    productName: `Mentorship session with ${mentor.name}`,
    successUrl,
    cancelUrl,
    customerEmail: req.user!.email,
  });
  if (!session) return;
  const updated = await prisma.stripePayment.update({
    where: { id: stripePayment.id },
    data: { stripeSessionId: session.stripeSessionId, checkoutUrl: session.checkoutUrl },
  });
  res.status(201).json({ paymentId: updated.id, redirectUrl: session.checkoutUrl });
});

// ============================================================
// CHECKOUT — GIG ESCROW FUNDING
// ============================================================
router.post('/checkout/gig/:gigId', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const gig = await prisma.gig.findUnique({ where: { id: req.params.gigId } });
  if (!gig) return res.status(404).json({ message: 'Gig not found.' });
  if (gig.postedById !== req.user!.id) return res.status(403).json({ message: 'Only the gig owner can fund escrow for this gig.' });
  if (gig.status !== 'assigned' || !gig.assignedFreelancerId) {
    return res.status(400).json({ message: 'Gig must be in "assigned" status with a freelancer to fund escrow.' });
  }
  const existingTransaction = await prisma.gigTransaction.findUnique({ where: { gigId: gig.id } });
  if (existingTransaction) return res.status(400).json({ message: 'Escrow has already been funded for this gig.' });
  const application = await prisma.gigApplication.findFirst({
    where: { gigId: gig.id, applicantId: gig.assignedFreelancerId, status: 'accepted' },
  });
  if (!application) return res.status(400).json({ message: 'No accepted application found for this gig.' });
  const reusableEscrow = await findReusablePendingOrder(req.user!.id, 'GIG_ESCROW_FUNDING', gig.id);
  if (reusableEscrow) return res.status(200).json({ paymentId: reusableEscrow.id, redirectUrl: reusableEscrow.checkoutUrl });

  const currency = checkoutCurrency(req);
  const amount = convertGelToStripeMinorUnits(application.bidAmount, currency);
  const stripePayment = await prisma.stripePayment.create({
    data: {
      stripeSessionId: `pending-${crypto.randomUUID()}`,
      userId: req.user!.id,
      purpose: 'GIG_ESCROW_FUNDING',
      paymentModel: paymentModelForPurpose('GIG_ESCROW_FUNDING'),
      referenceId: gig.id,
      amount,
      amountGel: application.bidAmount,
      currency,
      status: 'PENDING',
    },
  });
  const { successUrl, cancelUrl } = resultRedirects(stripePayment.id);
  const session = await createStripeSessionOrRespond(res, {
    externalOrderId: stripePayment.id,
    amount,
    currency: currency.toLowerCase() as 'usd' | 'eur',
    productName: `Escrow funding: ${gig.title}`,
    successUrl,
    cancelUrl,
    customerEmail: req.user!.email,
  });
  if (!session) return;
  const updated = await prisma.stripePayment.update({
    where: { id: stripePayment.id },
    data: { stripeSessionId: session.stripeSessionId, checkoutUrl: session.checkoutUrl },
  });
  res.status(201).json({ paymentId: updated.id, redirectUrl: session.checkoutUrl });
});

// ============================================================
// CHECKOUT — DIGITAL PRODUCT
// ============================================================
router.post('/checkout/product/:productId', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const product = await prisma.digitalProduct.findUnique({ where: { id: req.params.productId } });
  // Only published products can be bought — archived/pending/rejected ones 404.
  if (!product || product.status !== 'APPROVED') return res.status(404).json({ message: 'Product not found.' });
  if (product.price <= 0) return res.status(400).json({ message: 'This product is free — claim it directly instead of checking out.' });
  const existingPurchase = await prisma.productPurchase.findUnique({
    where: { userId_productId: { userId: req.user!.id, productId: product.id } },
  });
  if (existingPurchase?.paymentStatus === 'COMPLETED') return res.status(400).json({ message: 'You already own this product.' });
  const reusable = await findReusablePendingOrder(req.user!.id, 'PRODUCT', product.id);
  if (reusable) return res.status(200).json({ paymentId: reusable.id, redirectUrl: reusable.checkoutUrl });

  // Admin/manager/moderator test-mode bypass — same posture as routes/
  // payments.ts's identical BOG-side bypass.
  const requesterAdminRole = (await prisma.user.findUnique({ where: { id: req.user!.id }, select: { adminRole: true } }))?.adminRole;
  if (requesterAdminRole) {
    const freePayment = await prisma.stripePayment.create({
      data: {
        stripeSessionId: `admin-test-${crypto.randomUUID()}`,
        userId: req.user!.id,
        purpose: 'PRODUCT',
        paymentModel: paymentModelForPurpose('PRODUCT'),
        referenceId: product.id,
        amount: 0,
        amountGel: 0,
        currency: 'USD',
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
    await completeProductPurchase({ userId: req.user!.id, productId: product.id, amount: 0 });
    return res.status(201).json({ paymentId: freePayment.id, redirectUrl: null, purchased: true });
  }

  // The actual charged amount when a discount is active — same reasoning as
  // routes/payments's BOG checkout: the platform's commission applies to
  // whatever this converts to, never the original price.
  let productPriceGel = getCurrentProductPrice(product);
  const rawPromoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode : null;
  let appliedPromo: { id: string } | null = null;
  if (rawPromoCode) {
    try {
      await rejectGiftCardCode(rawPromoCode);
      const applied = await applyPromoToCheckout(rawPromoCode, 'DIGITAL_PRODUCT', product.id, productPriceGel);
      productPriceGel = applied.chargeAmount;
      appliedPromo = applied.appliedPromo;
    } catch (err) {
      if (err instanceof PromoCodeError) return res.status(400).json({ message: err.message });
      throw err;
    }
  }

  if (productPriceGel <= 0) {
    const freePayment = await prisma.stripePayment.create({
      data: {
        stripeSessionId: `promo-${crypto.randomUUID()}`,
        userId: req.user!.id,
        purpose: 'PRODUCT',
        paymentModel: paymentModelForPurpose('PRODUCT'),
        referenceId: product.id,
        amount: 0,
        amountGel: 0,
        currency: 'USD',
        status: 'COMPLETED',
        completedAt: new Date(),
        promoCodeId: appliedPromo?.id ?? null,
      },
    });
    await completeProductPurchase({ userId: req.user!.id, productId: product.id, amount: 0 });
    return res.status(201).json({ paymentId: freePayment.id, redirectUrl: null, purchased: true });
  }

  const currency = checkoutCurrency(req);
  const amount = convertGelToStripeMinorUnits(productPriceGel, currency);
  const stripePayment = await prisma.stripePayment.create({
    data: {
      stripeSessionId: `pending-${crypto.randomUUID()}`,
      userId: req.user!.id,
      purpose: 'PRODUCT',
      paymentModel: paymentModelForPurpose('PRODUCT'),
      referenceId: product.id,
      amount,
      amountGel: productPriceGel,
      currency,
      status: 'PENDING',
      promoCodeId: appliedPromo?.id ?? null,
    },
  });
  const { successUrl, cancelUrl } = resultRedirects(stripePayment.id);
  const session = await createStripeSessionOrRespond(res, {
    externalOrderId: stripePayment.id,
    amount,
    currency: currency.toLowerCase() as 'usd' | 'eur',
    productName: product.title,
    successUrl,
    cancelUrl,
    customerEmail: req.user!.email,
  });
  if (!session) return;
  const updated = await prisma.stripePayment.update({
    where: { id: stripePayment.id },
    data: { stripeSessionId: session.stripeSessionId, checkoutUrl: session.checkoutUrl },
  });
  res.status(201).json({ paymentId: updated.id, redirectUrl: session.checkoutUrl });
});

// ============================================================
// CHECKOUT — GIFT CARD
// Same card rules as BOG's POST /payments/checkout/gift-card (one schema,
// checkoutGiftCardSchema: 20-5000 GEL, whole tetri). The buyer is charged the
// face value converted to USD/EUR. The GiftCard row stays PENDING_PAYMENT
// until Stripe confirms the payment (webhook or status poll ->
// applyStripePaymentResult), which mints the code and sends the emails.
// ============================================================
router.post('/checkout/gift-card', checkoutRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const parsed = checkoutGiftCardSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid gift card details.', errors: parsed.error.issues });
  const input = parsed.data;
  const amountGel = giftCardAmountTetri(input.amountGel); // tetri, like every amountGel
  const currency = checkoutCurrency(req);
  const amount = convertGelToStripeMinorUnits(amountGel, currency);

  const { giftCard, stripePayment } = await prisma.$transaction(async (tx) => {
    const giftCard = await createPendingGiftCard(tx, req.user!.id, input);
    const stripePayment = await tx.stripePayment.create({
      data: {
        stripeSessionId: `pending-${crypto.randomUUID()}`,
        userId: req.user!.id,
        purpose: 'GIFT_CARD',
        paymentModel: paymentModelForPurpose('GIFT_CARD'),
        referenceId: giftCard.id,
        amount,
        amountGel,
        currency,
        status: 'PENDING',
      },
    });
    return { giftCard, stripePayment };
  });

  const { successUrl, cancelUrl } = resultRedirects(stripePayment.id);
  const session = await createStripeSessionOrRespond(res, {
    externalOrderId: stripePayment.id,
    amount,
    currency: currency.toLowerCase() as 'usd' | 'eur',
    productName: `CDC Gift Card ${input.amountGel} GEL`,
    successUrl,
    cancelUrl,
    customerEmail: req.user!.email,
    // An unpaid card must not stay payable for Stripe's default 24h.
    expiresAt: Math.floor(Date.now() / 1000) + LEARNING_CHECKOUT_EXPIRY_SECONDS,
  }, async () => {
    // Gateway unreachable/unconfigured: nothing was charged, drop the card (before the error response goes out).
    await prisma.$transaction(async (tx) => {
      await tx.stripePayment.update({ where: { id: stripePayment.id }, data: { status: 'FAILED' } });
      await cancelGiftCardPurchase(giftCard.id, tx);
    });
  });
  if (!session) return;
  const updated = await prisma.stripePayment.update({
    where: { id: stripePayment.id },
    data: { stripeSessionId: session.stripeSessionId, checkoutUrl: session.checkoutUrl },
  });
  res.status(201).json({ paymentId: updated.id, giftCardId: giftCard.id, redirectUrl: session.checkoutUrl });
});

// A refunded or disputed Stripe payment for a gift card must switch the bearer
// code off (BOG refunds do the same in bogRefundService); otherwise the buyer
// keeps the money back while the code stays spendable. Idempotent.
export async function revokeGiftCardForStripeIntent(paymentIntentId: string | null): Promise<boolean> {
  if (!paymentIntentId) return false;
  const payment = await prisma.stripePayment.findFirst({ where: { stripePaymentIntentId: paymentIntentId, purpose: 'GIFT_CARD' } });
  if (!payment) return false;
  const card = await prisma.giftCard.findUnique({ where: { id: payment.referenceId }, select: { promoCodeId: true } });
  if (!card?.promoCodeId) return false;
  await prisma.promoCode.update({ where: { id: card.promoCodeId }, data: { isActive: false } });
  Sentry.captureMessage('Stripe gift card payment refunded/disputed: code deactivated', { extra: { stripePaymentId: payment.id, giftCardId: payment.referenceId } });
  return true;
}

// ============================================================
// WEBHOOK — public, no auth. Authenticity comes entirely from Stripe's own
// signature (see stripePaymentService.constructStripeWebhookEvent), verified
// against the raw request body captured by server.ts's express.json({verify})
// hook — the same mechanism the BOG callback handler already relies on.
// ============================================================
router.post('/webhook', async (req: Request, res: Response) => {
  const signature = req.headers['stripe-signature'];
  if (typeof signature !== 'string' || !req.rawBody) {
    return res.status(400).json({ message: 'Missing Stripe signature.' });
  }
  let event: Stripe.Event;
  try {
    event = constructStripeWebhookEvent(req.rawBody, signature);
  } catch (err) {
    console.error('[stripe-webhook] signature verification failed:', err instanceof Error ? err.message : err);
    return res.status(400).json({ message: 'Invalid Stripe signature.' });
  }

  if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created') {
    const obj = event.data.object as { payment_intent?: string | { id: string } | null };
    const intent = typeof obj.payment_intent === 'string' ? obj.payment_intent : obj.payment_intent?.id ?? null;
    try {
      await revokeGiftCardForStripeIntent(intent);
    } catch (err) {
      Sentry.captureException(err, { extra: { eventType: event.type } });
      return res.status(500).json({ message: 'Failed to process webhook.' });
    }
    return res.status(200).json({ received: true });
  }

  if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired'].includes(event.type)) {
    // Every other event type (payment_intent.*, charge.*, etc.) is either
    // redundant with checkout.session.completed for this integration's
    // "did the Checkout Session finish" model, or not something this app
    // currently acts on — ack and move on rather than erroring.
    return res.status(200).json({ received: true });
  }

  const session = event.data.object as Stripe.Checkout.Session;
  const stripePayment = await prisma.stripePayment.findUnique({ where: { stripeSessionId: session.id } });
  if (!stripePayment) {
    // Signature was valid but we don't recognize this session id — this
    // fires for every session created before its row was updated with the
    // real id (a narrow race between session creation and our own DB
    // update above) or for a session from a different environment's keys
    // pointing at this webhook by mistake; ack either way, nothing to do.
    return res.status(200).json({ received: true });
  }
  if (stripePayment.status !== 'PENDING') {
    return res.status(200).json({ received: true }); // already processed — idempotent no-op
  }

  try {
    if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
      await markStripeCheckoutExpired(stripePayment.id, event);
    } else {
      await applyStripePaymentResult(stripePayment.id, session, event);
    }
  } catch (err) {
    console.error('[stripe-webhook] failed to apply payment result:', err);
    Sentry.captureException(err, { extra: { stripePaymentId: stripePayment.id, sessionId: session.id, eventType: event.type } });
    // 500 so Stripe retries; fulfillment below is idempotent (status guard
    // above + the same per-purpose unique-constraint guards BOG's handler uses).
    return res.status(500).json({ message: 'Failed to process webhook.' });
  }
  res.status(200).json({ received: true });
});

// Shared by the webhook's checkout.session.expired branch and the /status
// poll + paymentReconciliationService's own expired handling — an abandoned
// Stripe Checkout session must not leave a SCHEDULED-but-unpaid
// MentorshipBooking permanently blocking the mentor's slot, regardless of
// which of those three paths is the one that notices the expiry first. Same
// "free the slot back up" fix as the BOG failure path in
// payments.ts's applyBogPaymentResult.
export async function markStripeCheckoutExpired(stripePaymentId: string, rawEvent: unknown) {
  // One transaction: a FAILED payment must never be left with a live card/slot.
  await prisma.$transaction(async (tx) => {
    const changed = await tx.stripePayment.updateMany({
      where: { id: stripePaymentId, status: 'PENDING' },
      data: { status: 'FAILED', rawEvent: rawEvent as any },
    });
    if (!changed.count) return;
    const stripePayment = await tx.stripePayment.findUniqueOrThrow({ where: { id: stripePaymentId } });
    if (stripePayment.purpose === 'MENTORSHIP') {
      await tx.mentorshipBooking.updateMany({
        where: { stripePaymentId: stripePayment.id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED' },
      });
    }
    if (stripePayment.purpose === 'GIFT_CARD') await cancelGiftCardPurchase(stripePayment.referenceId, tx);
    await releasePromoUse(stripePayment, tx);
  });
}

export async function applyStripePaymentResult(stripePaymentId: string, session: Stripe.Checkout.Session, rawEvent: unknown) {
  // Checkout completion can precede settlement for delayed payment methods.
  if (session.payment_status !== 'paid') return;
  if (await completeLearningPayment('STRIPE', stripePaymentId, rawEvent, typeof session.payment_intent === 'string' ? session.payment_intent : null)) return;
  const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : null;
  // The payment turns COMPLETED in the SAME transaction as the fulfillment
  // (product access, subscription, enrollment, escrow). If fulfillment throws,
  // everything rolls back and the payment stays PENDING, so the webhook's 500
  // makes Stripe retry and the retry (or the /status poll) fulfills it.
  // Previously the payment was marked COMPLETED first; a failed fulfillment
  // then left the buyer charged with nothing, and every retry was skipped as
  // "already processed". The row lock makes webhook + poll one completion.
  const completed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM stripe_payments WHERE id = ${stripePaymentId} FOR UPDATE`;
    const payment = await tx.stripePayment.findUnique({ where: { id: stripePaymentId } });
    if (!payment || payment.status !== 'PENDING') return null;
    let newCourse: { id: string; title: string } | null = null;
    let giftCardMinted = false;

    if (payment.purpose === 'GIFT_CARD') {
      // A card is money: only mint when Stripe's own session says exactly what
      // we asked it to charge (never trust the row alone). A mismatch is left
      // PENDING for a human, with an alert.
      if (session.amount_total !== payment.amount || session.currency?.toUpperCase() !== payment.currency) {
        Sentry.captureMessage('Stripe gift card payment does not match the order', { extra: { stripePaymentId, expected: payment.amount, got: session.amount_total, currency: session.currency } });
        return null;
      }
    }

    if (payment.purpose === 'PRODUCT') {
      // GEL, not payment.amount (USD/EUR cents) — see amountGel's own schema
      // comment. The creator's earningsBalance is GEL tetri.
      await completeProductPurchase({ userId: payment.userId, productId: payment.referenceId, amount: payment.amountGel }, tx);
    } else if (payment.purpose === 'ENGLISH_TUTOR_SUBSCRIPTION') {
      // Not idempotent on its own (each call adds a period), so it must only
      // ever run inside this locked, status-guarded transaction.
      await completeTutorSubscriptionPurchase(payment.userId, tx);
    } else if (payment.purpose === 'COURSE') {
      // Normally handled by completeLearningPayment above; kept as a fallback.
      const { isNewEnrollment, course } = await completeCoursePurchase({ userId: payment.userId, courseId: payment.referenceId, amount: payment.amountGel }, tx);
      if (isNewEnrollment && course) newCourse = course;
    } else if (payment.purpose === 'LIVE_TRAINING') {
      await completeLiveTrainingPurchase({ userId: payment.userId, liveTrainingId: payment.referenceId }, tx);
    } else if (payment.purpose === 'GIFT_CARD') {
      // Idempotent (PENDING_PAYMENT -> SCHEDULED claim): one code per card.
      giftCardMinted = await claimGiftCardPurchase(payment.referenceId, tx);
    } else if (payment.purpose === 'GIG_ESCROW_FUNDING') {
      // captureEscrow writes outside this transaction, but it is idempotent
      // (one GigTransaction per gig), so a rolled-back attempt is safe to retry.
      const gig = await tx.gig.findUnique({ where: { id: payment.referenceId } });
      const existingTransaction = gig ? await tx.gigTransaction.findUnique({ where: { gigId: gig.id } }) : null;
      if (gig && gig.assignedFreelancerId && !existingTransaction) {
        const application = await tx.gigApplication.findFirst({
          where: { gigId: gig.id, applicantId: gig.assignedFreelancerId, status: 'accepted' },
        });
        if (application) {
          await captureEscrow({
            gigId: gig.id,
            gigApplicationId: application.id,
            clientId: gig.postedById,
            freelancerId: gig.assignedFreelancerId,
            // GEL tetri (what the freelancer's earningsBalance is in); currency
            // stays what the client was actually charged in, for the audit trail.
            grossAmount: payment.amountGel,
            currency: payment.currency,
            providerRef: payment.stripeSessionId,
          });
        }
      }
    }

    const updated = await tx.stripePayment.update({
      where: { id: payment.id },
      data: { status: 'COMPLETED', completedAt: new Date(), stripePaymentIntentId: paymentIntentId, rawEvent: rawEvent as any },
    });
    return { stripePayment: updated, newCourse, giftCardMinted };
  }, { timeout: 20_000 });
  if (!completed) return;
  const { stripePayment, newCourse, giftCardMinted } = completed;
  if (newCourse) await notifyCourseEnrollment(stripePayment.userId, newCourse).catch((err) => console.error('[stripe-webhook] enrollment notification failed:', err));

  // Email only after the payment + code are committed (and only by the call
  // that minted it); a failed send is logged and never undoes the payment.
  if (giftCardMinted) {
    await deliverDueGiftCard(stripePayment.referenceId).catch((err) => console.error('[stripe-webhook] gift card delivery failed:', err));
  }

  // Mentorship: the payment itself is the booking confirmation; escrow,
  // calendar and emails below each log + alert on failure without undoing it.
  if (stripePayment.purpose === 'MENTORSHIP') {
    const booking = await prisma.mentorshipBooking.findUnique({
      where: { stripePaymentId: stripePayment.id },
      include: { mentor: { select: { name: true, email: true } }, student: { select: { name: true, email: true } } },
    });
    if (!booking) return;

    try {
      // Places the payment into escrow — does NOT credit the mentor yet.
      // See mentorshipEscrowService.ts's own comment for the full release
      // lifecycle (student confirmation, 24h auto-release, or admin
      // dispute resolution).
      // GEL, not stripePayment.amount (USD/EUR cents) — see amountGel's own
      // schema comment.
      await captureMentorshipEscrow({ bookingId: booking.id, grossAmount: stripePayment.amountGel });
    } catch (err) {
      // Same reasoning as payments.ts's identical BOG-path capture — a
      // failure here leaves the booking paid-but-unescrowed with nothing
      // alerting anyone to retry it.
      console.error('[stripe-webhook] Failed to capture mentorship escrow:', err);
      Sentry.captureException(err, { extra: { stripePaymentId: stripePayment.id, bookingId: booking.id, stage: 'captureMentorshipEscrow' } });
    }

    let meetLink: string | null = null;
    try {
      const event = await createMentorshipCalendarEvent({
        studentEmail: booking.student.email,
        studentName: booking.student.name,
        studentPhone: booking.studentPhone,
        mentorEmail: booking.mentor.email,
        mentorName: booking.mentor.name,
        scheduledAt: booking.scheduledAt,
        durationMinutes: DEFAULT_SESSION_MINUTES,
        consultationDescription: booking.consultationDescription,
      });
      meetLink = event.meetLink;
      await prisma.mentorshipBooking.update({
        where: { id: booking.id },
        data: { googleEventId: event.eventId, googleMeetLink: event.meetLink, calendarSyncError: null },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Calendar event creation failed.';
      console.error('[stripe-webhook] Google Calendar event creation failed:', message);
      await prisma.mentorshipBooking.update({ where: { id: booking.id }, data: { calendarSyncError: message } });
    }

    try {
      await sendMentorshipBookingEmails({
        bookingId: booking.id,
        mentorName: booking.mentor.name,
        mentorEmail: booking.mentor.email,
        studentName: booking.student.name,
        studentEmail: booking.student.email,
        studentPhone: booking.studentPhone,
        scheduledAt: booking.scheduledAt,
        durationMinutes: DEFAULT_SESSION_MINUTES,
        meetLink,
        consultationDescription: booking.consultationDescription,
      });
    } catch (err) {
      console.error('[stripe-webhook] Mentorship booking emails failed:', err);
    }
  }
}

// ============================================================
// STATUS POLLING — used by the frontend's post-redirect result page while
// waiting for the async webhook to land.
// ============================================================
router.get('/status/:paymentId', authenticate, async (req: Request, res: Response) => {
  const stripePayment = await prisma.stripePayment.findUnique({ where: { id: req.params.paymentId } });
  if (!stripePayment || stripePayment.userId !== req.user!.id) {
    return res.status(404).json({ message: 'Payment not found.' });
  }

  if (stripePayment.status === 'PENDING' && !stripePayment.stripeSessionId.startsWith('pending-')) {
    try {
      const session = await getStripeCheckoutSession(stripePayment.stripeSessionId);
      if (session.status === 'complete' && session.payment_status === 'paid') {
        await applyStripePaymentResult(stripePayment.id, session, { reconciledFrom: 'status-poll' });
      } else if (session.status === 'expired') {
        await markStripeCheckoutExpired(stripePayment.id, { reconciledFrom: 'status-poll' });
      }
    } catch (err) {
      console.error('[stripe-status] reconciliation fetch failed:', err);
    }
  }

  const fresh = await prisma.stripePayment.findUnique({ where: { id: stripePayment.id } });

  let booking: { scheduledAt: Date; googleMeetLink: string | null; calendarSyncError: string | null } | null = null;
  if (fresh!.purpose === 'MENTORSHIP') {
    booking = await prisma.mentorshipBooking.findUnique({
      where: { stripePaymentId: fresh!.id },
      select: { scheduledAt: true, googleMeetLink: true, calendarSyncError: true },
    });
  }

  res.json({
    data: {
      id: fresh!.id,
      status: fresh!.status,
      purpose: fresh!.purpose,
      referenceId: fresh!.referenceId,
      amount: fresh!.amount,
      currency: fresh!.currency,
      booking,
    },
  });
});

export default router;
