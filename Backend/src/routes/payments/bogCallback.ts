/**
 * BOG webhook + status polling. applyBogPaymentResult() is the single place
 * that turns a gateway result into a completed/failed purchase for every
 * payment purpose; it is also used by admin reconciliation
 * (paymentReconciliationService, adminFinance).
 */
import { completeAiToolSubscriptionPayment } from '../../services/payments/aiToolSubscriptionService';
import { completeMentorPassPayment } from '../../services/courseMentorAgent/seats/passService';
import { completeLearningPassPayment } from '../../services/payments/learningPassFulfillment';
import { Router, Request, Response } from 'express';
import { BogPayment, Prisma } from '@prisma/client';
import * as Sentry from '@sentry/node';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { captureHRSupportEscrow } from '../../services/payments/hrSupportEscrowService';
import { getBogOrderDetails, verifyBogCallbackSignature, BogOrderStatusKey } from '../../services/payments/bogPaymentService';
import { captureEscrow } from '../../services/payments/escrowService';
import { completeProductPurchase } from '../../services/marketplace/productSaleService';
import { completeCoursePurchase } from '../../services/learning/courseSaleService';
import { DEFAULT_SESSION_MINUTES } from '../../services/learning/mentorAvailabilityService';
import { createMentorshipCalendarEvent } from '../../services/integrations/googleCalendarService';
import { captureMentorshipEscrow } from '../../services/payments/mentorshipEscrowService';
import { sendMentorshipBookingEmails, sendHRSupportRequestAlertEmail } from '../../services/integrations/emailService';
import { notifyCourseEnrollment } from '../../services/learning/courseEnrollmentNotification';
import { completeLiveTrainingPurchase } from '../../services/learning/liveTrainingSaleService';
import { completeLearningPayment } from '../../services/payments/learningPaymentFulfillment';
import { completeTutorSubscriptionPurchase } from '../../services/educator/englishTutorSubscriptionService';
import { completeEducatorVipPurchase } from '../../services/educator/educatorVipService';
import { completeAgentPurchase } from '../../services/ai/agentSubscriptionService';
import { completeChildrensBookPurchase } from '../../services/childrensBook/bookPurchaseFulfillment';
import { startFinalGeneration } from '../../services/childrensBook/bookFinalGenerationService';
import { claimBookAnimationPurchase, startPaidBookAnimation } from '../../services/childrensBook/bookAnimationService';
import { claimGiftCardPurchase, deliverDueGiftCard, cancelGiftCardPurchase, releaseGiftCardHold } from '../../services/payments/giftCardService';
import { completeColoringCreditPurchase, failColoringCreditPurchase } from '../../services/coloringPages/coloringCreditService';
import { completeAiCreditTopup, failAiCreditTopup } from '../../services/aiCredits/topupService';

const router = Router();

// ============================================================
// CALLBACK / WEBHOOK — public, no auth. Authenticity comes entirely from
// the RSA signature (see bogPaymentService.verifyBogCallbackSignature),
// verified against the raw request body captured by server.ts's
// express.json({ verify }) hook.
// ============================================================
router.post('/bog/callback', async (req: Request, res: Response) => {
  const signature = req.headers['callback-signature'];
  if (typeof signature !== 'string' || !req.rawBody) {
    return res.status(400).json({ message: 'Missing callback signature.' });
  }
  if (!verifyBogCallbackSignature(req.rawBody, signature)) {
    return res.status(400).json({ message: 'Invalid callback signature.' });
  }

  const payload = req.body as { body?: { order_id?: string; order_status?: { key?: BogOrderStatusKey } } };
  const bogOrderId = payload.body?.order_id;
  const statusKey = payload.body?.order_status?.key;
  if (!bogOrderId || !statusKey) {
    return res.status(400).json({ message: 'Malformed callback payload.' });
  }

  const bogPayment = await prisma.bogPayment.findUnique({ where: { bogOrderId } });
  if (!bogPayment) {
    // Signature was valid but we don't recognize this order — ack anyway so
    // BOG doesn't retry forever; nothing to reconcile on our side.
    return res.status(200).json({ received: true });
  }
  if (bogPayment.status !== 'PENDING') {
    return res.status(200).json({ received: true }); // already processed — idempotent no-op
  }

  try {
    await applyBogPaymentResult(bogPayment.id, statusKey, payload);
  } catch (err) {
    console.error('[bog-callback] failed to apply payment result:', err);
    // Caught and reported explicitly — this handler responds with its own
    // status/body instead of throwing, so it never reaches
    // Sentry.setupExpressErrorHandler (see server.ts). A failure here means
    // real money changed hands on BOG's side but the platform (escrow,
    // enrollment, payout) never caught up, which is exactly the kind of
    // error that needs an alert, not just a log line.
    Sentry.captureException(err, { extra: { bogPaymentId: bogPayment.id, bogOrderId, statusKey } });
    // 500 so BOG's retry mechanism re-delivers. Safe: a failed completion
    // rolled back entirely (the payment is still PENDING), and a completed
    // one is skipped by the status guard / row lock.
    return res.status(500).json({ message: 'Failed to process callback.' });
  }
  res.status(200).json({ received: true });
});

export async function applyBogPaymentResult(
  bogPaymentId: string,
  statusKey: BogOrderStatusKey,
  rawCallback: unknown
) {
  const terminalFailureStatuses: BogOrderStatusKey[] = ['rejected', 'refunded', 'refunded_partially'];
  if (statusKey !== 'completed' && !terminalFailureStatuses.includes(statusKey)) {
    // Non-terminal (created/processing/auth_requested/blocked/...) — nothing to do yet.
    return;
  }

  if (statusKey !== 'completed') {
    await failBogPayment(bogPaymentId, rawCallback);
    return;
  }

  // Course / live-training and AI-tool payments have their own atomic
  // completion (status + access in one transaction).
  if (await completeAiToolSubscriptionPayment(bogPaymentId, rawCallback)) return;
  if (await completeMentorPassPayment(bogPaymentId, rawCallback)) return;
  if (await completeLearningPassPayment(bogPaymentId, rawCallback)) return;
  if (await completeLearningPayment('BOG', bogPaymentId, rawCallback)) return;

  const completed = await completeBogPaymentAtomically(bogPaymentId, rawCallback);
  if (completed) await runPostCompletionSideEffects(completed);
}

// What the transaction hands to the post-commit step: things that talk to the
// outside world (emails, calendar, background renders) and must never run for
// a completion that was rolled back.
type BogCompletion = {
  bogPayment: BogPayment;
  newCourse: { id: string; title: string } | null;
  startBookGeneration: boolean;
  bookAnimationId: string | null;
  giftCardMinted: boolean;
};

// The payment row turns COMPLETED in the SAME transaction as the fulfillment
// (product access, subscription period, enrollment, credits, escrow). If any
// fulfillment step throws, everything rolls back and the payment stays
// PENDING, so the callback's 500 makes BOG retry and the retry (or the
// /bog/status poll, or admin reconciliation) fulfills it. Previously the
// payment was marked COMPLETED first: a failed fulfillment left the buyer
// charged with nothing, and every retry was skipped as "already processed".
// The row lock (SELECT ... FOR UPDATE) turns concurrent callbacks/polls into
// exactly one completion: the second caller waits, then sees COMPLETED.
async function completeBogPaymentAtomically(bogPaymentId: string, rawCallback: unknown): Promise<BogCompletion | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM bog_payments WHERE id = ${bogPaymentId} FOR UPDATE`;
    const payment = await tx.bogPayment.findUnique({ where: { id: bogPaymentId } });
    if (!payment || payment.status !== 'PENDING') return null;

    const result: Omit<BogCompletion, 'bogPayment'> = {
      newCourse: null, startBookGeneration: false, bookAnimationId: null, giftCardMinted: false,
    };
    // A gift-card-paid part is prepaid revenue too, so seller/instructor
    // shares are computed on cash + gift card.
    const grossWithGiftCard = payment.amount + payment.giftCardAmount;

    switch (payment.purpose) {
      case 'COURSE': {
        // Normally handled by completeLearningPayment above; kept as a fallback.
        const { isNewEnrollment, course } = await completeCoursePurchase(
          { userId: payment.userId, courseId: payment.referenceId, amount: grossWithGiftCard }, tx
        );
        if (isNewEnrollment && course) result.newCourse = course;
        break;
      }
      case 'LIVE_TRAINING':
        await completeLiveTrainingPurchase({ userId: payment.userId, liveTrainingId: payment.referenceId }, tx);
        break;
      case 'PRODUCT':
        // Completes the purchase and, for a product with a real external
        // creator, credits their net share — see productSaleService.ts.
        await completeProductPurchase({ userId: payment.userId, productId: payment.referenceId, amount: grossWithGiftCard }, tx);
        break;
      case 'ENGLISH_TUTOR_SUBSCRIPTION':
        // Not idempotent on its own (each call adds a period) — safe only
        // because it runs inside this locked, status-guarded transaction.
        await completeTutorSubscriptionPurchase(payment.userId, tx);
        break;
      case 'EDUCATOR_VIP':
        await completeEducatorVipPurchase(payment.userId, tx);
        break;
      case 'BUSINESS_AI_AGENT': {
        const done = await completeAgentPurchase(payment.referenceId, tx);
        if (!done) console.warn(`[bog-callback] Business AI agent ${payment.referenceId} was deleted before payment ${payment.id} completed.`);
        break;
      }
      case 'CHILDRENS_BOOK': {
        // PAYMENT_PENDING -> PAID; generation starts after the commit.
        const { handled } = await completeChildrensBookPurchase({ bookProjectId: payment.referenceId }, tx);
        result.startBookGeneration = handled;
        break;
      }
      case 'BOOK_ANIMATION':
        result.bookAnimationId = await claimBookAnimationPurchase({ bookProjectId: payment.referenceId, paidVia: 'BOG' }, tx);
        break;
      case 'COLORING_CREDITS':
        // Adds the pack's credits once (PENDING -> COMPLETED claim on the purchase).
        await completeColoringCreditPurchase(payment.referenceId, tx);
        break;
      case 'AI_CREDITS':
        // Adds the top-up's credits to the wallet once (PENDING -> COMPLETED claim on the top-up).
        await completeAiCreditTopup(payment.referenceId, tx);
        break;
      case 'QR_CODE':
        // Nothing to grant: the COMPLETED row itself is the plan (services/payments/qrCodeAccess.ts).
        break;
      case 'GIFT_CARD':
        // Mints the code now; the email goes out after the commit (or on the chosen date).
        result.giftCardMinted = await claimGiftCardPurchase(payment.referenceId, tx);
        break;
      case 'GIG_ESCROW_FUNDING': {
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
              grossAmount: payment.amount,
              currency: payment.currency,
              providerRef: payment.bogOrderId,
            }, tx);
          }
        }
        break;
      }
      case 'MENTORSHIP': {
        // Places the payment into escrow (does NOT credit the mentor yet —
        // see mentorshipEscrowService.ts). Inside the transaction on purpose:
        // a capture failure used to be logged and swallowed, leaving the
        // booking paid-but-unescrowed; now it rolls back and BOG retries.
        const booking = await tx.mentorshipBooking.findUnique({ where: { bogPaymentId: payment.id }, select: { id: true } });
        if (booking) await captureMentorshipEscrow({ bookingId: booking.id, grossAmount: payment.amount }, tx);
        break;
      }
      case 'HR_SUPPORT':
        // Same reasoning as MENTORSHIP above.
        await captureHRSupportEscrow({ requestId: payment.referenceId, grossAmount: payment.amount }, tx);
        break;
      default:
        break;
    }

    const bogPayment = await tx.bogPayment.update({
      where: { id: payment.id },
      data: { status: 'COMPLETED', completedAt: new Date(), rawCallback: rawCallback as Prisma.InputJsonValue },
    });
    return { bogPayment, ...result };
  }, { timeout: 20_000 });
}

// Runs only after the completion above has committed. Each step is
// best-effort: the buyer already has access, so a failed email/calendar
// call is logged (and alerted where it matters), never rolled back.
async function runPostCompletionSideEffects(completed: BogCompletion) {
  const { bogPayment } = completed;

  if (completed.newCourse) {
    await notifyCourseEnrollment(bogPayment.userId, completed.newCourse)
      .catch((err) => console.error('[bog-callback] enrollment notification failed:', err));
  }
  if (completed.startBookGeneration) {
    // A failure to start here is retried by the startup resume sweep / the user's Retry.
    await startFinalGeneration(bogPayment.referenceId)
      .catch((err) => console.error('[bog-callback] Failed to start children\'s book generation:', err));
  }
  if (completed.bookAnimationId) await startPaidBookAnimation(completed.bookAnimationId);
  if (completed.giftCardMinted) {
    await deliverDueGiftCard(bogPayment.referenceId)
      .catch((err) => console.error('[bog-callback] gift card delivery failed:', err));
  }

  if (bogPayment.purpose === 'MENTORSHIP') {
    const booking = await prisma.mentorshipBooking.findUnique({
      where: { bogPaymentId: bogPayment.id },
      include: { mentor: { select: { name: true, email: true } }, student: { select: { name: true, email: true } } },
    });
    // Should always exist (created alongside the BogPayment at checkout) —
    // if genuinely missing there's nothing to put on a calendar.
    if (!booking) return;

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
      // Payment already succeeded and the booking record exists either way —
      // a calendar failure (not configured, API error) is recorded for an
      // admin to follow up on, never rolled back into a failed payment.
      const message = err instanceof Error ? err.message : 'Calendar event creation failed.';
      console.error('[bog-callback] Google Calendar event creation failed:', message);
      await prisma.mentorshipBooking.update({ where: { id: booking.id }, data: { calendarSyncError: message } })
        .catch((e) => console.error('[bog-callback] could not record calendarSyncError:', e));
    }

    // Mentor/student/admin confirmation emails fire regardless of whether
    // the calendar sync above succeeded — meetLink is just null in the
    // email if it didn't, never a reason to drop the confirmation entirely.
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
      console.error('[bog-callback] Mentorship booking emails failed:', err);
    }
  } else if (bogPayment.purpose === 'HR_SUPPORT') {
    try {
      const hrRequest = await prisma.hRSupportRequest.findUnique({
        where: { id: bogPayment.referenceId },
        include: { vacancy: { select: { title: true } }, requestedBy: { select: { name: true, email: true } } },
      });
      if (hrRequest) {
        await sendHRSupportRequestAlertEmail({
          requestId: hrRequest.id,
          vacancyTitle: hrRequest.vacancy.title,
          employerName: hrRequest.requestedBy.name,
          employerEmail: hrRequest.requestedBy.email,
          candidateCount: hrRequest.candidateCount,
          grossAmount: hrRequest.grossAmount,
          currency: hrRequest.currency,
        });
      }
    } catch (err) {
      console.error('[bog-callback] HR Assistance alert email failed:', err);
    }
  }
}

// PENDING -> FAILED together with everything that undoes the checkout's
// up-front holds (gift card balance, mentorship slot, HR request, gift card /
// coloring purchase rows), all in one transaction: a crash half-way can no
// longer leave a FAILED payment with the slot or the gift card balance still
// held. Runs once: only the PENDING -> FAILED winner does the cleanup.
async function failBogPayment(bogPaymentId: string, rawCallback: unknown) {
  await prisma.$transaction(async (tx) => {
    const changed = await tx.bogPayment.updateMany({
      where: { id: bogPaymentId, status: 'PENDING' },
      data: { status: 'FAILED', rawCallback: rawCallback as Prisma.InputJsonValue },
    });
    if (!changed.count) return;
    const failedPayment = await tx.bogPayment.findUniqueOrThrow({ where: { id: bogPaymentId } });
    await releaseGiftCardHold(failedPayment, tx);
    // A mentorship booking is created up-front at checkout (before payment
    // completes) so the chosen slot survives the BOG redirect round-trip —
    // a declined card must free the slot again, not block it forever.
    if (failedPayment.purpose === 'MENTORSHIP') {
      await tx.mentorshipBooking.updateMany({
        where: { bogPaymentId: failedPayment.id, status: 'SCHEDULED' },
        data: { status: 'CANCELLED' },
      });
    } else if (failedPayment.purpose === 'GIFT_CARD') {
      await cancelGiftCardPurchase(failedPayment.referenceId, tx);
    } else if (failedPayment.purpose === 'COLORING_CREDITS') {
      await failColoringCreditPurchase(failedPayment.referenceId, tx);
    } else if (failedPayment.purpose === 'AI_CREDITS') {
      await failAiCreditTopup(failedPayment.referenceId, tx);
    } else if (failedPayment.purpose === 'HR_SUPPORT') {
      // Same reasoning as MENTORSHIP — the request row is created up-front.
      await tx.hRSupportRequest.updateMany({
        where: { id: failedPayment.referenceId, status: 'PENDING_PAYMENT' },
        data: { status: 'CANCELLED' },
      });
    }
  });
}

// ============================================================
// STATUS POLLING — used by the frontend's post-redirect result page while
// waiting for the async callback to land.
// ============================================================
router.get('/bog/status/:paymentId', authenticate, async (req: Request, res: Response) => {
  const bogPayment = await prisma.bogPayment.findUnique({ where: { id: req.params.paymentId } });
  if (!bogPayment || bogPayment.userId !== req.user!.id) {
    return res.status(404).json({ message: 'Payment not found.' });
  }

  if (bogPayment.status === 'PENDING' && !bogPayment.bogOrderId.startsWith('pending-')) {
    try {
      const details = await getBogOrderDetails(bogPayment.bogOrderId);
      await applyBogPaymentResult(bogPayment.id, details.order_status.key, { reconciledFrom: 'status-poll', details });
    } catch (err) {
      console.error('[bog-status] reconciliation fetch failed:', err);
    }
  }

  const fresh = await prisma.bogPayment.findUnique({ where: { id: bogPayment.id } });

  // Mentorship purchases: surface the booking's scheduled time + Meet link
  // once the callback (or this poll's own reconciliation above) has created
  // the calendar event, so the result page can show a real confirmation
  // instead of just a generic "payment completed".
  let booking: { scheduledAt: Date; googleMeetLink: string | null; calendarSyncError: string | null } | null = null;
  if (fresh!.purpose === 'MENTORSHIP') {
    booking = await prisma.mentorshipBooking.findUnique({
      where: { bogPaymentId: fresh!.id },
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
