/**
 * API client of the learning passes (Backend routes/payments/learningPassCheckout.ts): the offers (public) and the BOG checkout.
 * The price and the period always come from the server; this client never sends or decides them.
 */
import apiClient from './apiClient';

export type LearningPassKind = 'PAYG_7_DAY' | 'MONTHLY_30_DAY';

export interface LearningPassOfferData {
  kind: LearningPassKind;
  priceMinor: number;
  priceGel: number;
  days: number;
  needsCourse: boolean;
}

export type PassCheckoutResult = { redirectUrl: string; included?: false } | { redirectUrl: null; included: true };

export async function getLearningPassOffers(): Promise<LearningPassOfferData[]> {
  return (await apiClient.get<{ data: LearningPassOfferData[] }>('/payments/learning-pass/offers')).data.data;
}

/** Starts the BOG payment: send the buyer to `redirectUrl`; `included` means they already own that course (nothing to pay). */
export async function startLearningPassCheckout(input: { kind: LearningPassKind; courseId?: string | null }): Promise<PassCheckoutResult> {
  const res = await apiClient.post<{ redirectUrl: string | null; included?: boolean }>('/payments/checkout/learning-pass', input);
  if (res.data.included) return { redirectUrl: null, included: true };
  if (!res.data.redirectUrl) throw new Error('The payment page could not be created.');
  return { redirectUrl: res.data.redirectUrl };
}
