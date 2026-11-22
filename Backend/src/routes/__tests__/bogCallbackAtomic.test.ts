/**
 * Regression tests (2026-11 Codex audit, P1): a completed BOG payment whose
 * fulfillment (access / subscription / credits / escrow) fails must stay
 * PENDING so BOG's retry (or the /bog/status poll) fulfills it, and two
 * callbacks arriving together must fulfill exactly once. Before the fix the
 * payment was marked COMPLETED first, outside any transaction: a failed grant
 * left the buyer charged with nothing and every retry was skipped.
 *
 * No DB: prisma is an in-memory fake whose $transaction rolls back on error
 * and runs one transaction at a time (what the SELECT ... FOR UPDATE row lock
 * gives us on Postgres), same approach as stripeFulfillment.test.ts.
 */
type Payment = {
  id: string; status: string; purpose: string; userId: string; referenceId: string;
  amount: number; giftCardAmount: number; currency: string; bogOrderId: string; promoCodeId: string | null;
};

const db: { payment: Payment; bookingStatus: string } = { payment: null as unknown as Payment, bookingStatus: 'SCHEDULED' };
let txQueue: Promise<unknown> = Promise.resolve();

const fakePrisma = {
  $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>): Promise<unknown> => {
    const run = async () => {
      const snapshot = { payment: { ...db.payment }, bookingStatus: db.bookingStatus };
      try {
        return await fn(fakePrisma);
      } catch (err) {
        db.payment = snapshot.payment; // rollback
        db.bookingStatus = snapshot.bookingStatus;
        throw err;
      }
    };
    const result = txQueue.then(run, run);
    txQueue = result.catch(() => undefined);
    return result;
  }),
  $queryRaw: jest.fn(async () => []),
  bogPayment: {
    findUnique: jest.fn(async () => ({ ...db.payment })),
    findUniqueOrThrow: jest.fn(async () => ({ ...db.payment })),
    update: jest.fn(async ({ data }: { data: Partial<Payment> }) => {
      db.payment = { ...db.payment, ...data };
      return { ...db.payment };
    }),
    updateMany: jest.fn(async ({ where, data }: { where: { status?: string }; data: Partial<Payment> }) => {
      if (where.status && where.status !== db.payment.status) return { count: 0 };
      db.payment = { ...db.payment, ...data };
      return { count: 1 };
    }),
  },
  mentorshipBooking: {
    findUnique: jest.fn(async () => ({ id: 'b1', studentPhone: null, scheduledAt: new Date(), consultationDescription: null, mentor: { name: 'M', email: 'm@x' }, student: { name: 'S', email: 's@x' } })),
    update: jest.fn(async () => ({})),
    updateMany: jest.fn(async () => {
      db.bookingStatus = 'CANCELLED';
      return { count: 1 };
    }),
  },
  hRSupportRequest: { findUnique: jest.fn(async () => null), updateMany: jest.fn(async () => ({ count: 1 })) },
};

jest.mock('../../lib/prisma', () => ({ prisma: fakePrisma }));
jest.mock('@sentry/node', () => ({ captureException: jest.fn() }));
jest.mock('../../middleware/auth', () => ({ authenticate: jest.fn() }));

const completeProductPurchase = jest.fn();
const completeTutorSubscriptionPurchase = jest.fn();
const completeEducatorVipPurchase = jest.fn();
const completeColoringCreditPurchase = jest.fn();
const claimGiftCardPurchase = jest.fn();
const deliverDueGiftCard = jest.fn(async () => undefined);
const captureMentorshipEscrow = jest.fn();
const sendMentorshipBookingEmails = jest.fn(async () => undefined);
const createMentorshipCalendarEvent = jest.fn(async () => ({ eventId: 'e1', meetLink: 'https://meet/x' }));
const completeChildrensBookPurchase = jest.fn();
const startFinalGeneration = jest.fn(async () => undefined);
const releaseGiftCardHold = jest.fn(async () => undefined);

jest.mock('../../services/marketplace/productSaleService', () => ({ completeProductPurchase: (...a: unknown[]) => completeProductPurchase(...a) }));
jest.mock('../../services/educator/englishTutorSubscriptionService', () => ({ completeTutorSubscriptionPurchase: (...a: unknown[]) => completeTutorSubscriptionPurchase(...a) }));
jest.mock('../../services/educator/educatorVipService', () => ({ completeEducatorVipPurchase: (...a: unknown[]) => completeEducatorVipPurchase(...a) }));
jest.mock('../../services/coloringPages/coloringCreditService', () => ({
  completeColoringCreditPurchase: (...a: unknown[]) => completeColoringCreditPurchase(...a),
  failColoringCreditPurchase: jest.fn(),
}));
jest.mock('../../services/payments/giftCardService', () => ({
  claimGiftCardPurchase: (...a: unknown[]) => claimGiftCardPurchase(...a),
  deliverDueGiftCard: (...a: unknown[]) => deliverDueGiftCard(...(a as [])),
  cancelGiftCardPurchase: jest.fn(),
  releaseGiftCardHold: (...a: unknown[]) => releaseGiftCardHold(...(a as [])),
}));
jest.mock('../../services/payments/mentorshipEscrowService', () => ({ captureMentorshipEscrow: (...a: unknown[]) => captureMentorshipEscrow(...a) }));
jest.mock('../../services/integrations/emailService', () => ({
  sendMentorshipBookingEmails: (...a: unknown[]) => sendMentorshipBookingEmails(...(a as [])),
  sendHRSupportRequestAlertEmail: jest.fn(),
}));
jest.mock('../../services/integrations/googleCalendarService', () => ({ createMentorshipCalendarEvent: (...a: unknown[]) => createMentorshipCalendarEvent(...(a as [])) }));
jest.mock('../../services/childrensBook/bookPurchaseFulfillment', () => ({ completeChildrensBookPurchase: (...a: unknown[]) => completeChildrensBookPurchase(...a) }));
jest.mock('../../services/childrensBook/bookFinalGenerationService', () => ({ startFinalGeneration: (...a: unknown[]) => startFinalGeneration(...(a as [])) }));
jest.mock('../../services/childrensBook/bookAnimationService', () => ({ claimBookAnimationPurchase: jest.fn(async () => null), startPaidBookAnimation: jest.fn() }));
jest.mock('../../services/payments/aiToolSubscriptionService', () => ({ completeAiToolSubscriptionPayment: jest.fn(async () => false) }));
jest.mock('../../services/payments/learningPaymentFulfillment', () => ({ completeLearningPayment: jest.fn(async () => false) }));
jest.mock('../../services/payments/hrSupportEscrowService', () => ({ captureHRSupportEscrow: jest.fn() }));
jest.mock('../../services/payments/bogPaymentService', () => ({ getBogOrderDetails: jest.fn(), verifyBogCallbackSignature: jest.fn() }));
jest.mock('../../services/payments/escrowService', () => ({ captureEscrow: jest.fn() }));
jest.mock('../../services/learning/courseSaleService', () => ({ completeCoursePurchase: jest.fn() }));
jest.mock('../../services/learning/mentorAvailabilityService', () => ({ DEFAULT_SESSION_MINUTES: 60 }));
jest.mock('../../services/learning/courseEnrollmentNotification', () => ({ notifyCourseEnrollment: jest.fn() }));
jest.mock('../../services/learning/liveTrainingSaleService', () => ({ completeLiveTrainingPurchase: jest.fn() }));
jest.mock('../../services/ai/agentSubscriptionService', () => ({ completeAgentPurchase: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyBogPaymentResult } = require('../payments/bogCallback') as typeof import('../payments/bogCallback');

function pending(purpose: string, referenceId = 'ref1'): Payment {
  return { id: 'p1', status: 'PENDING', purpose, userId: 'u1', referenceId, amount: 2900, giftCardAmount: 100, currency: 'GEL', bogOrderId: 'bog1', promoCodeId: null };
}

beforeEach(() => {
  jest.clearAllMocks();
  txQueue = Promise.resolve();
  db.bookingStatus = 'SCHEDULED';
  db.payment = pending('PRODUCT', 'prod1');
});

describe('BOG completion is atomic with fulfillment', () => {
  it('a failed product grant leaves the payment PENDING, and the retry grants it once', async () => {
    completeProductPurchase.mockRejectedValueOnce(new Error('db blip')).mockResolvedValueOnce({});
    await expect(applyBogPaymentResult('p1', 'completed', { try: 1 })).rejects.toThrow('db blip');
    expect(db.payment.status).toBe('PENDING');

    await applyBogPaymentResult('p1', 'completed', { try: 2 });
    expect(db.payment.status).toBe('COMPLETED');
    expect(completeProductPurchase).toHaveBeenCalledTimes(2);
    // Cash + gift card part, run with the transaction client.
    expect(completeProductPurchase).toHaveBeenLastCalledWith({ userId: 'u1', productId: 'prod1', amount: 3000 }, fakePrisma);

    await applyBogPaymentResult('p1', 'completed', { try: 3 }); // a late duplicate delivery
    expect(completeProductPurchase).toHaveBeenCalledTimes(2);
  });

  it('two callbacks arriving at the same time fulfill exactly once', async () => {
    db.payment = pending('ENGLISH_TUTOR_SUBSCRIPTION');
    completeTutorSubscriptionPurchase.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20)); // slow grant: the second callback arrives meanwhile
      return {};
    });
    await Promise.all([
      applyBogPaymentResult('p1', 'completed', { from: 'callback' }),
      applyBogPaymentResult('p1', 'completed', { from: 'callback-retry' }),
      applyBogPaymentResult('p1', 'completed', { from: 'status-poll' }),
    ]);
    expect(db.payment.status).toBe('COMPLETED');
    // Not idempotent on its own (each call adds a month) — must run once.
    expect(completeTutorSubscriptionPurchase).toHaveBeenCalledTimes(1);
    expect(completeTutorSubscriptionPurchase).toHaveBeenCalledWith('u1', fakePrisma);
  });

  it.each([
    ['EDUCATOR_VIP', () => completeEducatorVipPurchase],
    ['COLORING_CREDITS', () => completeColoringCreditPurchase],
    ['GIFT_CARD', () => claimGiftCardPurchase],
    ['CHILDRENS_BOOK', () => completeChildrensBookPurchase],
  ])('%s: a failed grant rolls back the COMPLETED status', async (purpose, grant) => {
    db.payment = pending(purpose);
    grant().mockRejectedValueOnce(new Error('grant failed')).mockResolvedValueOnce(purpose === 'CHILDRENS_BOOK' ? { handled: true } : true);
    await expect(applyBogPaymentResult('p1', 'completed', {})).rejects.toThrow('grant failed');
    expect(db.payment.status).toBe('PENDING');
    await applyBogPaymentResult('p1', 'completed', {});
    expect(db.payment.status).toBe('COMPLETED');
    expect(grant()).toHaveBeenLastCalledWith(expect.anything(), fakePrisma);
  });

  it('side effects (emails, generation, gift card delivery) run only after a successful commit', async () => {
    db.payment = pending('CHILDRENS_BOOK', 'book1');
    completeChildrensBookPurchase.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ handled: true });
    await expect(applyBogPaymentResult('p1', 'completed', {})).rejects.toThrow();
    expect(startFinalGeneration).not.toHaveBeenCalled();
    await applyBogPaymentResult('p1', 'completed', {});
    expect(startFinalGeneration).toHaveBeenCalledWith('book1');

    db.payment = pending('GIFT_CARD', 'gc1');
    claimGiftCardPurchase.mockResolvedValueOnce(true);
    await applyBogPaymentResult('p1', 'completed', {});
    expect(deliverDueGiftCard).toHaveBeenCalledWith('gc1');
  });

  it('mentorship: an escrow capture failure now rolls back (no more paid-but-unescrowed), emails wait for the commit', async () => {
    db.payment = pending('MENTORSHIP');
    captureMentorshipEscrow.mockRejectedValueOnce(new Error('escrow down')).mockResolvedValueOnce(undefined);
    await expect(applyBogPaymentResult('p1', 'completed', {})).rejects.toThrow('escrow down');
    expect(db.payment.status).toBe('PENDING');
    expect(sendMentorshipBookingEmails).not.toHaveBeenCalled();

    await applyBogPaymentResult('p1', 'completed', {});
    expect(db.payment.status).toBe('COMPLETED');
    expect(captureMentorshipEscrow).toHaveBeenLastCalledWith({ bookingId: 'b1', grossAmount: 2900 }, fakePrisma);
    expect(sendMentorshipBookingEmails).toHaveBeenCalledTimes(1);
  });

  it('a failed post-commit email does not undo the completed payment', async () => {
    db.payment = pending('MENTORSHIP');
    captureMentorshipEscrow.mockResolvedValue(undefined);
    sendMentorshipBookingEmails.mockRejectedValueOnce(new Error('resend down'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await applyBogPaymentResult('p1', 'completed', {});
    } finally {
      log.mockRestore();
    }
    expect(db.payment.status).toBe('COMPLETED');
  });

  it('a terminal failure marks FAILED and frees the holds in the same transaction; it runs once', async () => {
    db.payment = { ...pending('MENTORSHIP'), promoCodeId: 'gift1' };
    await applyBogPaymentResult('p1', 'rejected', {});
    await applyBogPaymentResult('p1', 'rejected', {}); // duplicate delivery
    expect(db.payment.status).toBe('FAILED');
    expect(db.bookingStatus).toBe('CANCELLED');
    expect(releaseGiftCardHold).toHaveBeenCalledTimes(1);
    expect(releaseGiftCardHold).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }), fakePrisma);
  });

  it('a non-terminal status changes nothing', async () => {
    await applyBogPaymentResult('p1', 'processing' as never, {});
    expect(db.payment.status).toBe('PENDING');
    expect(completeProductPurchase).not.toHaveBeenCalled();
  });
});
