// API client for LEGO QR billing: every account has 5 free permanent codes, then a plan is needed: monthly 29 GEL (up to 50 new codes a
// day) or annual 249 GEL. The server decides everything (Backend services/payments/qrCodeAccess.ts); the prices below are only the
// display fallback until the status answer arrives, and a backend test keeps them equal to the server's.
import { isAxiosError } from 'axios';
import apiClient from './apiClient';

export const QR_FREE_CODES = 5;
export const QR_PLAN_DAILY_LIMIT = 50;
export const QR_PRICE_MONTHLY_GEL = 29;
export const QR_PRICE_ANNUAL_GEL = 249;

export type QrPlanKey = 'monthly' | 'annual';

export interface QrBillingStatus {
  isAdmin: boolean;
  freeCodes: { limit: number; used: number; remaining: number };
  plan: { active: boolean; planKey: QrPlanKey | null; expiresAt: string | null };
  daily: { limit: number; used: number; remaining: number };
}

export async function getQrBillingStatus(): Promise<QrBillingStatus> {
  const { data } = await apiClient.get<QrBillingStatus>('/payments/qr-code/status', { silent401: true });
  return data;
}

/** 'ok' = this code may be made (a free code or a plan code was spent); 'payment' = choose a plan first; 'daily' = 50 codes today already. */
export type QrSpendResult = 'ok' | 'payment' | 'daily';

export async function spendQrCode(): Promise<QrSpendResult> {
  try {
    await apiClient.post('/payments/qr-code/consume');
    return 'ok';
  } catch (err) {
    if (isAxiosError(err) && err.response?.status === 402) return 'payment';
    if (isAxiosError(err) && err.response?.status === 429) return 'daily';
    throw err;
  }
}

/** Opens a BOG order for the chosen plan and returns the bank page to send the buyer to. */
export async function startQrCheckout(plan: QrPlanKey, lang?: string): Promise<string> {
  const { data } = await apiClient.post<{ redirectUrl: string }>('/payments/qr-code/checkout', { plan, lang });
  return data.redirectUrl;
}
