/**
 * LEGO QR launch promo (owner decision 2026-12-19): every QR code is free through 31 March 2027, Tbilisi time. Promo codes are
 * recorded as qr_code_issues rows with source PROMO, so they never use up the 5 free codes (those stay for after the promo), and
 * they keep the 50-per-rolling-day limit as an abuse guard. Upload and traffic limits do not change: a free account still has the
 * free tier (services/qrUploads/qrLimits.ts). The rules that use this live in qrCodeAccess.ts; the frontend shows the badge from
 * the same date (Frontend services/qrBillingService.ts; config/__tests__/qrFrontendSync.test.ts keeps them equal).
 * Its own module so route tests can switch the promo on and off without faking the clock.
 */

/** First moment after the promo: 1 April 2027, 00:00 in Tbilisi (UTC+4, no daylight saving). */
export const QR_PROMO_ENDS_AT = new Date('2027-04-01T00:00:00+04:00');

export function isQrPromoActive(now: Date = new Date()): boolean {
  return now.getTime() < QR_PROMO_ENDS_AT.getTime();
}
