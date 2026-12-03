// AI-tool credits API client (Backend routes/aiCredits.ts and routes/payments/aiCreditsCheckout.ts).
import apiClient from './apiClient';

export interface CreditStatus {
  /** True for holders of a paid AI tools pass: only they spend credits. */
  metered: boolean;
  /** 80 for each active paid 30-day period (no rollover between periods). */
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyLeft: number;
  /** Bought top-ups: one-time, never expire, spent after the period's allowance. */
  topupBalance: number;
  totalAvailable: number;
  /** When the current period ends (its unused credits are then gone); null without a paid period. */
  periodEndsAt: string | null;
  periodEndsInSeconds: number | null;
  /** True when a next 30-day period is already paid (a fresh 80 then). */
  renewsAtPeriodEnd: boolean;
}

export interface TopupPack { id: string; priceTetri: number; credits: number }

export async function getCreditStatus(): Promise<CreditStatus> {
  const response = await apiClient.get<{ data: CreditStatus }>('/ai-credits/status');
  return response.data.data;
}

/** Starts the BOG payment for a pack; returns where to send the browser. */
export async function startCreditTopup(packId: string): Promise<{ redirectUrl: string | null }> {
  const response = await apiClient.post<{ paymentId: string; redirectUrl: string | null }>(`/payments/checkout/ai-credits/${packId}`, {});
  return { redirectUrl: response.data.redirectUrl };
}

/** True when an API error is the "credits used up" answer (HTTP 429, code CREDITS_EXHAUSTED). */
export function isCreditsExhausted(err: unknown): boolean {
  const response = (err as { response?: { status?: number; data?: { code?: string } } })?.response;
  return response?.status === 429 && response?.data?.code === 'CREDITS_EXHAUSTED';
}
