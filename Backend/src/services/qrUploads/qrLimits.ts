/**
 * Service (qrUploads). Upload and traffic limits of the QR generator per tier, and which tier an account is on. Owner decision
 * 2026-12-17 (unit economics: storage is negligible, CDN traffic is the open-ended cost):
 *   free  (no active plan, incl. an expired one): photo or document up to 10 MB each, 20 MB stored, no video, 2 GB traffic / month
 *   plan  (29 GEL / 30 days or 249 GEL / 365 days): photo 10 MB, document 25 MB, video 50 MB, 200 MB stored, 20 GB traffic / month
 *   admin: plan limits for uploads, traffic not capped (still counted).
 * Worst case at 20 GB: about 0.2 USD (Europe) to 1.2 USD (the dearest CDN region) a month against 7.7 to 10.7 USD of plan revenue.
 * Upload checks: routes/qrUploads.ts. Traffic: qrTraffic.ts. The frontend mirrors these numbers in services/qrBillingService.ts
 * (config/__tests__/qrFrontendSync.test.ts keeps them equal).
 */
import { activeQrPlan, isPlatformAdmin } from '../payments/qrCodeAccess';

const MB = 1024 * 1024;
const GB = 1024 * MB;

export type QrUploadKind = 'image' | 'document' | 'video';
export type QrTier = 'free' | 'plan' | 'admin';

export interface QrTierLimits {
  /** Largest file per kind in MB; a kind that is missing is not allowed on this tier. */
  maxMb: Partial<Record<QrUploadKind, number>>;
  quotaBytes: number;
  /** null = not capped. */
  trafficBytesPerMonth: number | null;
}

export const QR_TIER_LIMITS: Record<QrTier, QrTierLimits> = {
  free: { maxMb: { image: 10, document: 10 }, quotaBytes: 20 * MB, trafficBytesPerMonth: 2 * GB },
  plan: { maxMb: { image: 10, document: 25, video: 50 }, quotaBytes: 200 * MB, trafficBytesPerMonth: 20 * GB },
  admin: { maxMb: { image: 10, document: 25, video: 50 }, quotaBytes: 200 * MB, trafficBytesPerMonth: null },
};

export async function qrTierOf(userId: string, now = new Date()): Promise<QrTier> {
  if (await isPlatformAdmin(userId)) return 'admin';
  return (await activeQrPlan(userId, now)).active ? 'plan' : 'free';
}
