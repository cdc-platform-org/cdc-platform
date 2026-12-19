// API client for LEGO QR billing: every account has 5 free permanent codes, then a plan is needed: monthly 29 GEL (up to 50 new codes a
// day) or annual 249 GEL. Until 31 March 2027 every code is free (promo, Backend services/payments/qrPromo.ts). The server decides
// everything (Backend services/payments/qrCodeAccess.ts); the prices and the promo date below are only the display fallback until the
// status answer arrives (and for visitors who are not signed in), and a backend test keeps them equal to the server's.
import { isAxiosError } from 'axios';
import apiClient from './apiClient';

export const QR_FREE_CODES = 5;
export const QR_PLAN_DAILY_LIMIT = 50;
export const QR_PRICE_MONTHLY_GEL = 29;
export const QR_PRICE_ANNUAL_GEL = 249;
// Launch promo: free through 31 March 2027, Tbilisi time (this is the first moment after it). The badge text lives next to the date.
export const QR_PROMO_ENDS_AT = '2027-04-01T00:00:00+04:00';
export const QR_PROMO_LABEL = { ka: 'უფასო 31 მარტამდე', en: 'Free until March 31' } as const;
/** Client clock; only decides what the page shows. Spending a code is decided by the server. */
export const isQrPromoActive = (now: number = Date.now()): boolean => now < Date.parse(QR_PROMO_ENDS_AT);
// Upload and traffic limits per tier (Backend services/qrUploads/qrLimits.ts; a backend test keeps them equal). Shown on the tool page
// and in the paywall; the live numbers for the signed-in account come with the status answer (uploads / traffic).
// pdfImages = Photos -> PDF: photos per PDF and the whole upload in MB.
export const QR_UPLOAD_TIERS = {
  free: { maxMb: { image: 10, document: 10 }, storageMb: 20, trafficGb: 2, pdfImages: { maxImages: 5, maxTotalMb: 40 } },
  plan: { maxMb: { image: 10, document: 25, video: 50 }, storageMb: 200, trafficGb: 20, pdfImages: { maxImages: 30, maxTotalMb: 80 } },
} as const;

export interface QrPdfImageLimits { maxImages: number; maxTotalMb: number }

export type QrPlanKey = 'monthly' | 'annual';

export interface QrBillingStatus {
  isAdmin: boolean;
  freeCodes: { limit: number; used: number; remaining: number };
  plan: { active: boolean; planKey: QrPlanKey | null; expiresAt: string | null };
  daily: { limit: number; used: number; remaining: number };
  // Missing only while an older backend is live.
  promo?: { active: boolean; endsAt: string };
  uploads?: { tier: 'free' | 'plan' | 'admin'; maxMb: Partial<Record<'image' | 'document' | 'video', number>>; quotaBytes: number; usedBytes: number; pdfImages?: QrPdfImageLimits };
  traffic?: { limitBytes: number | null; usedBytes: number };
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
