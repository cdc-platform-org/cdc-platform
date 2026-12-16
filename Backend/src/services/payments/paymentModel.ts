/**
 * Service (payments, billing & escrow).
 * Exports: paymentModelForPurpose.
 */
import { BogPaymentPurpose, PaymentModel } from '@prisma/client';

// Single source of truth for BogPayment.paymentModel/StripePayment.paymentModel
// — every checkout route that creates one of those rows calls this instead
// of re-deriving DIRECT/ESCROW itself, so the mapping can't drift between
// the two gateways' checkout routes (payments.ts / stripePayments.ts).
const PAYMENT_MODEL_BY_PURPOSE: Record<BogPaymentPurpose, PaymentModel> = {
  AI_TOOL_SUBSCRIPTION: 'DIRECT',
  MENTOR_STUDENT_PASS: 'DIRECT',
  COURSE: 'DIRECT',
  PRODUCT: 'DIRECT',
  LIVE_TRAINING: 'DIRECT',
  ENGLISH_TUTOR_SUBSCRIPTION: 'DIRECT',
  CHILDRENS_BOOK: 'DIRECT',
  BOOK_ANIMATION: 'DIRECT',
  GIFT_CARD: 'DIRECT',
  EDUCATOR_VIP: 'DIRECT',
  BUSINESS_AI_AGENT: 'DIRECT',
  COLORING_CREDITS: 'DIRECT',
  AI_CREDITS: 'DIRECT',
  LEARNING_PASS: 'DIRECT',
  QR_CODE: 'DIRECT',
  MENTORSHIP: 'ESCROW',
  HR_SUPPORT: 'ESCROW',
  GIG_ESCROW_FUNDING: 'ESCROW',
};

export function paymentModelForPurpose(purpose: BogPaymentPurpose): PaymentModel {
  return PAYMENT_MODEL_BY_PURPOSE[purpose];
}
