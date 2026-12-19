/**
 * Service (qrUploads). The CDC corner button on the public photo viewer (qrViewer.ts, Frontend pages/qr/[id].tsx): a link to the
 * LEGO QR generator, the "price" of a free QR. Owner rule 2026-12-19: removing it is a paid feature from day one, also during the
 * launch promo (qrPromo.ts does not touch it). Paid = an active QR plan (a COMPLETED BogPayment with purpose QR_CODE, verified by
 * the bank callback: payments/qrCodeAccess.ts activeQrPlan) or a platform admin, i.e. any tier but 'free' (qrLimits.ts).
 * A QR made by a paying account starts without the button; the owner can switch it back on and off (routes/qrUploads.ts PATCH).
 * The viewer hides it only while the owner still pays: when the plan ends, the button comes back by itself.
 */
import { prisma } from '../../lib/prisma';
import { qrTierOf } from './qrLimits';

export async function qrBrandingEntitled(userId: string, now = new Date()): Promise<boolean> {
  return (await qrTierOf(userId, now)) !== 'free';
}

/** Shown unless the owner removed it AND still has the paid entitlement. */
export const showsCdcButton = (brandingRemoved: boolean, ownerEntitled: boolean): boolean => !(brandingRemoved && ownerEntitled);

export type QrBrandingResult = { ok: true; brandingRemoved: boolean } | { ok: false; code: 'NOT_FOUND' | 'PREMIUM_REQUIRED' };

/**
 * The owner switches the button for one of their QR files. Someone else's file, an unknown or a taken-down one is NOT_FOUND (an id
 * never reveals another user's file). Removing needs the paid entitlement (PREMIUM_REQUIRED otherwise); showing it again is always allowed.
 */
export async function setQrBranding(userId: string, publicId: string, removed: boolean, now = new Date()): Promise<QrBrandingResult> {
  const row = await prisma.qrUpload.findUnique({ where: { publicId }, select: { id: true, userId: true, deletedAt: true } });
  if (!row || row.deletedAt || row.userId !== userId) return { ok: false, code: 'NOT_FOUND' };
  if (removed && !(await qrBrandingEntitled(userId, now))) return { ok: false, code: 'PREMIUM_REQUIRED' };
  await prisma.qrUpload.update({ where: { id: row.id }, data: { brandingRemoved: removed } });
  return { ok: true, brandingRemoved: removed };
}
