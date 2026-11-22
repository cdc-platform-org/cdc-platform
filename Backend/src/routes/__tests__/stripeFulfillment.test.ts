/**
 * Regression test (2026-11 audit): a paid Stripe checkout whose fulfillment
 * fails must stay PENDING so the webhook retry fulfills it. Before the fix
 * the payment was marked COMPLETED first and every retry was skipped, so the
 * buyer was charged and got nothing. No DB: prisma is an in-memory fake whose
 * $transaction rolls back on error, like Postgres.
 */
type Payment = { id: string; status: string; purpose: string; userId: string; referenceId: string; amountGel: number; currency: string; stripeSessionId: string };

const db: { payment: Payment } = { payment: null as unknown as Payment };

const fakePrisma = {
  $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>): Promise<unknown> => {
    const snapshot = { ...db.payment };
    try {
      return await fn(fakePrisma);
    } catch (err) {
      db.payment = snapshot; // rollback
      throw err;
    }
  }),
  $queryRaw: jest.fn(async () => []),
  stripePayment: {
    findUnique: jest.fn(async () => ({ ...db.payment })),
    update: jest.fn(async ({ data }: { data: Partial<Payment> }) => {
      db.payment = { ...db.payment, ...data };
      return { ...db.payment };
    }),
  },
};

jest.mock('../../lib/prisma', () => ({ prisma: fakePrisma }));
const completeProductPurchase = jest.fn();
const completeTutorSubscriptionPurchase = jest.fn();
jest.mock('../../services/marketplace/productSaleService', () => ({ completeProductPurchase: (...a: unknown[]) => completeProductPurchase(...a) }));
jest.mock('../../services/educator/englishTutorSubscriptionService', () => ({
  completeTutorSubscriptionPurchase: (...a: unknown[]) => completeTutorSubscriptionPurchase(...a),
  TUTOR_SUBSCRIPTION_PRICE_GEL: 2900,
}));
jest.mock('../../services/payments/learningPaymentFulfillment', () => ({ completeLearningPayment: jest.fn(async () => false) }));
jest.mock('@prisma/client', () => ({ Prisma: { PrismaClientKnownRequestError: class extends Error {} } }));
jest.mock('@sentry/node', () => ({ captureException: jest.fn() }));
jest.mock('../../middleware/auth', () => ({ authenticate: jest.fn(), requireApproved: jest.fn() }));
jest.mock('../../middleware/rateLimit', () => ({ rateLimit: () => jest.fn() }));
jest.mock('../../schemas/paymentSchemas', () => ({ checkoutMentorshipSchema: {} }));
jest.mock('../../services/payments/stripePaymentService', () => ({}));
jest.mock('../../services/payments/escrowService', () => ({ captureEscrow: jest.fn() }));
jest.mock('../../services/learning/courseSaleService', () => ({ completeCoursePurchase: jest.fn() }));
jest.mock('../../services/payments/paymentModel', () => ({ paymentModelForPurpose: jest.fn() }));
jest.mock('../../services/learning/coursePricing', () => ({ getCurrentPrice: jest.fn() }));
jest.mock('../../services/marketplace/productPricing', () => ({ getCurrentProductPrice: jest.fn() }));
jest.mock('../../services/payments/couponService', () => ({ PromoCodeError: class extends Error {} }));
jest.mock('../../services/learning/mentorAvailabilityService', () => ({ SlotUnavailableError: class extends Error {}, DEFAULT_SESSION_MINUTES: 60 }));
jest.mock('../../services/integrations/googleCalendarService', () => ({ createMentorshipCalendarEvent: jest.fn() }));
jest.mock('../../services/payments/mentorshipEscrowService', () => ({ captureMentorshipEscrow: jest.fn() }));
jest.mock('../../services/integrations/emailService', () => ({ sendMentorshipBookingEmails: jest.fn() }));
jest.mock('../../services/learning/courseEnrollmentNotification', () => ({ notifyCourseEnrollment: jest.fn() }));
jest.mock('../../services/learning/liveTrainingSaleService', () => ({ completeLiveTrainingPurchase: jest.fn(), notifyLiveTrainingEnrollment: jest.fn() }));
jest.mock('../../services/learning/liveTrainingPricing', () => ({ getCurrentLiveTrainingPrice: jest.fn() }));
jest.mock('../../services/payments/learningCheckoutService', () => ({ reserveLearningCheckout: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { applyStripePaymentResult } = require('../stripePayments') as typeof import('../stripePayments');

const paidSession = { payment_status: 'paid', payment_intent: 'pi_1' } as never;

beforeEach(() => {
  jest.clearAllMocks();
  db.payment = { id: 'p1', status: 'PENDING', purpose: 'PRODUCT', userId: 'u1', referenceId: 'prod1', amountGel: 2900, currency: 'USD', stripeSessionId: 'cs_1' };
});

describe('Stripe completion is atomic with fulfillment', () => {
  it('a failed product grant leaves the payment PENDING, and the retry grants it', async () => {
    completeProductPurchase.mockRejectedValueOnce(new Error('db blip')).mockResolvedValueOnce({});
    await expect(applyStripePaymentResult('p1', paidSession, { try: 1 })).rejects.toThrow('db blip');
    expect(db.payment.status).toBe('PENDING');

    await applyStripePaymentResult('p1', paidSession, { try: 2 });
    expect(db.payment.status).toBe('COMPLETED');
    expect(completeProductPurchase).toHaveBeenCalledTimes(2);
    expect(completeProductPurchase).toHaveBeenLastCalledWith({ userId: 'u1', productId: 'prod1', amount: 2900 }, fakePrisma);
  });

  it('an already completed payment is not fulfilled twice', async () => {
    completeProductPurchase.mockResolvedValue({});
    await applyStripePaymentResult('p1', paidSession, {});
    await applyStripePaymentResult('p1', paidSession, {});
    expect(completeProductPurchase).toHaveBeenCalledTimes(1);
  });

  it('the English tutor subscription is extended once, inside the transaction', async () => {
    db.payment.purpose = 'ENGLISH_TUTOR_SUBSCRIPTION';
    completeTutorSubscriptionPurchase.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({});
    await expect(applyStripePaymentResult('p1', paidSession, {})).rejects.toThrow();
    expect(db.payment.status).toBe('PENDING');
    await applyStripePaymentResult('p1', paidSession, {});
    await applyStripePaymentResult('p1', paidSession, {});
    expect(db.payment.status).toBe('COMPLETED');
    expect(completeTutorSubscriptionPurchase).toHaveBeenCalledTimes(2);
    expect(completeTutorSubscriptionPurchase).toHaveBeenLastCalledWith('u1', fakePrisma);
  });

  it('an unpaid (delayed) session changes nothing', async () => {
    await applyStripePaymentResult('p1', { payment_status: 'unpaid' } as never, {});
    expect(db.payment.status).toBe('PENDING');
    expect(completeProductPurchase).not.toHaveBeenCalled();
  });
});
