import apiClient from './apiClient';
import type { GiftCardCheckoutInput } from './giftCardService';
import { BogPaymentPurpose, BogPaymentStatus, BogPaymentBookingInfo } from './paymentService';

// International-currency (USD/EUR) counterpart to paymentService.ts's BOG
// checkout functions — same shapes/conventions, hitting /payments/stripe/*
// instead of /payments/*. Used for non-Georgian-locale checkout (see each
// checkout call site's `lang === 'ka' ? BOG : Stripe` branch).

export type StripeCurrency = 'usd' | 'eur';

export interface StripeCheckoutResult {
  paymentId: string;
  redirectUrl: string;
}

export interface StripeCourseCheckoutResult {
  paymentId: string;
  redirectUrl: string | null;
  enrolled?: boolean;
}

export interface StripeProductCheckoutResult {
  paymentId: string;
  // null when the admin test-mode bypass fired.
  redirectUrl: string | null;
  purchased?: boolean;
}

export interface StripePaymentStatusData {
  id: string;
  status: BogPaymentStatus;
  purpose: BogPaymentPurpose;
  referenceId: string;
  amount: number;
  currency: string;
  booking: BogPaymentBookingInfo | null;
}

export async function checkoutCourseStripe(
  courseId: string,
  promoCode?: string,
  currency: StripeCurrency = 'usd'
): Promise<StripeCourseCheckoutResult> {
  const response = await apiClient.post<StripeCourseCheckoutResult>(`/payments/stripe/checkout/course/${courseId}`, {
    promoCode,
    currency,
  });
  return response.data;
}

export async function checkoutMentorshipStripe(params: {
  mentorId: string;
  scheduledAt: string;
  studentPhone: string;
  consultationDescription?: string;
  currency?: StripeCurrency;
}): Promise<StripeCheckoutResult> {
  const response = await apiClient.post<StripeCheckoutResult>('/payments/stripe/checkout/mentorship', params);
  return response.data;
}

export async function checkoutGigEscrowStripe(gigId: string, currency: StripeCurrency = 'usd'): Promise<StripeCheckoutResult> {
  const response = await apiClient.post<StripeCheckoutResult>(`/payments/stripe/checkout/gig/${gigId}`, { currency });
  return response.data;
}

export async function checkoutProductStripe(productId: string, promoCode?: string, currency: StripeCurrency = 'usd'): Promise<StripeProductCheckoutResult> {
  const response = await apiClient.post<StripeProductCheckoutResult>(`/payments/stripe/checkout/product/${productId}`, { promoCode, currency });
  return response.data;
}

// `enrolled` is returned only for a legitimate zero-price checkout.
export async function checkoutLiveTrainingStripe(id: string, promoCode?: string, currency: StripeCurrency = 'usd'): Promise<StripeCourseCheckoutResult> {
  const response = await apiClient.post<StripeCourseCheckoutResult>(`/payments/stripe/checkout/live-training/${id}`, { promoCode, currency });
  return response.data;
}

export async function checkoutEnglishTutorSubscriptionStripe(promoCode?: string, currency: StripeCurrency = 'usd'): Promise<StripeCourseCheckoutResult> {
  const response = await apiClient.post<StripeCourseCheckoutResult>('/payments/stripe/checkout/english-tutor', { promoCode, currency });
  return response.data;
}

// Same body as the BOG checkout (checkoutGiftCard); the server validates the
// amount (20-5000 GEL) and charges its USD/EUR equivalent. The code is minted
// and emailed only after Stripe confirms the payment.
export async function checkoutGiftCardStripe(
  input: GiftCardCheckoutInput,
  currency: StripeCurrency = 'usd'
): Promise<{ paymentId: string; giftCardId: string; redirectUrl: string }> {
  const response = await apiClient.post('/payments/stripe/checkout/gift-card', { ...input, currency });
  return response.data;
}

export async function getStripePaymentStatus(paymentId: string): Promise<StripePaymentStatusData> {
  const response = await apiClient.get<{ data: StripePaymentStatusData }>(`/payments/stripe/status/${encodeURIComponent(paymentId)}`);
  return response.data.data;
}

// The backend answers 501 on every /payments/stripe/* checkout while
// STRIPE_SECRET_KEY isn't set (StripeNotConfiguredError). Until Stripe is
// switched on, a non-Georgian visitor would otherwise hit a dead end at
// checkout — so fall back to BOG, which takes international cards too
// (charged in GEL). Any other error is re-thrown unchanged.
export function isStripeNotConfiguredError(err: unknown): boolean {
  return (err as { response?: { status?: number } })?.response?.status === 501;
}

export interface StripePublicConfig {
  enabled: boolean;
  gelToUsd?: number;
  gelToEur?: number;
}

// One request per page load: every checkout picker on the page shares it.
// Any failure is treated as "Stripe off" so checkout still works via BOG.
let stripeConfigPromise: Promise<StripePublicConfig> | null = null;
export function getStripeConfig(): Promise<StripePublicConfig> {
  if (!stripeConfigPromise) {
    stripeConfigPromise = apiClient
      .get<StripePublicConfig>('/payments/stripe/config')
      .then((r) => ({ ...r.data, enabled: Boolean(r.data?.enabled) }))
      .catch(() => ({ enabled: false }));
  }
  return stripeConfigPromise;
}

export async function stripeWithBogFallback<S, B>(stripeCheckout: () => Promise<S>, bogCheckout: () => Promise<B>): Promise<S | B> {
  try {
    return await stripeCheckout();
  } catch (err) {
    if (isStripeNotConfiguredError(err)) return bogCheckout();
    throw err;
  }
}
