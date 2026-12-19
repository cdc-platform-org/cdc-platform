// API client for LEGO QR billing. Freemium: link and photo QR codes are always free (up to 50 a day; the photo page carries the CDC
// corner button); until the promo cutoff every code is free (Backend services/payments/qrPromo.ts, env LEGO_QR_PROMO_UNTIL); after it an
// uploaded document spends one of 5 free codes, then needs a plan: monthly 29 GEL or annual 249 GEL. Premium (= a plan) also removes the
// CDC button (setQrBranding), adds video and more storage. The server decides everything (Backend services/payments/qrCodeAccess.ts,
// services/qrUploads/qrBranding.ts); the prices below are only the display fallback until the status answer arrives, and a backend test
// keeps them equal to the server's. Promo date and badge texts: qrPromo.ts.
import { isAxiosError } from 'axios';
import apiClient from './apiClient';
import type { QrPromoState } from './qrPromo';

export { QR_FREE_BASE_LABEL, QR_PREMIUM_LABEL, QR_PROMO_DEFAULT_ENDS_AT, isQrPromoActive, qrPromoLabel, type QrPromoState } from './qrPromo';

export const QR_FREE_CODES = 5;
export const QR_PLAN_DAILY_LIMIT = 50;
export const QR_PRICE_MONTHLY_GEL = 29;
export const QR_PRICE_ANNUAL_GEL = 249;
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

/** Public: whether the promo runs and its cutoff, for the tool page before sign-in (follows the server's env). */
export async function getQrPromo(): Promise<QrPromoState> {
  const { data } = await apiClient.get<QrPromoState>('/payments/qr-code/promo', { silent401: true });
  return data;
}

/** What the code is made of: link and photo codes (image, pdf = Photos -> PDF) are always free; a document counts after the promo. */
export type QrCodeKind = 'link' | 'image' | 'pdf' | 'document' | 'video';

/** 'ok' = this code may be made (a free code or a plan code was spent); 'payment' = choose a plan first; 'daily' = 50 codes today already. */
export type QrSpendResult = 'ok' | 'payment' | 'daily';

export async function spendQrCode(kind: QrCodeKind): Promise<QrSpendResult> {
  try {
    await apiClient.post('/payments/qr-code/consume', { kind });
    return 'ok';
  } catch (err) {
    if (isAxiosError(err) && err.response?.status === 402) return 'payment';
    if (isAxiosError(err) && err.response?.status === 429) return 'daily';
    throw err;
  }
}

/**
 * The owner's switch for the CDC corner button on the photo page of one QR. 'premium' = removing needs a plan (the server checks the
 * paid entitlement, also during the promo); showing it again always works.
 */
export async function setQrBranding(publicId: string, removed: boolean): Promise<'ok' | 'premium'> {
  try {
    await apiClient.patch(`/qr-uploads/${encodeURIComponent(publicId)}/branding`, { removed });
    return 'ok';
  } catch (err) {
    if (isAxiosError(err) && err.response?.status === 402) return 'premium';
    throw err;
  }
}

/** Opens a BOG order for the chosen plan and returns the bank page to send the buyer to. */
export async function startQrCheckout(plan: QrPlanKey, lang?: string): Promise<string> {
  const { data } = await apiClient.post<{ redirectUrl: string }>('/payments/qr-code/checkout', { plan, lang });
  return data.redirectUrl;
}
