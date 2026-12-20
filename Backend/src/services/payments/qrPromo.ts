/**
 * LEGO QR launch promo (owner decisions 2026-12-19, rule after it 2026-12-20). Until the cutoff every QR code is free (source PROMO,
 * 50 per rolling day as an abuse guard) and a free account may upload photos and documents within the free tier. After it the
 * freemium rule in qrCodeAccess.ts applies by itself: only link codes stay free for every registered user; a photo, document, video
 * or Photos -> PDF code needs a plan, and the free tier uploads nothing (qrUploads/qrLimits.ts qrUploadLimits; files from the promo
 * keep being served). Removing the CDC corner button is never part of the promo (qrUploads/qrBranding.ts).
 *
 * The cutoff is env LEGO_QR_PROMO_UNTIL: the first moment AFTER the promo, an ISO date-time with its offset (so it does not depend
 * on the server's time zone), default 1 April 2027 00:00 Tbilisi time (UTC+4, no daylight saving) = free through 31 March. It is
 * read on every call, so the switch happens by the clock with no deploy. A malformed value is ignored (default + one warning),
 * so a typo can never end the promo early or make it endless.
 * The frontend shows the server's date (status / promo endpoints in routes/payments/qrCodeCheckout.ts) and falls back to the same
 * default (Frontend services/qrBillingService.ts; config/__tests__/qrFrontendSync.test.ts keeps the defaults equal).
 * Its own module so route tests can switch the promo on and off without faking the clock.
 */

export const QR_PROMO_DEFAULT_ENDS_AT = '2027-04-01T00:00:00+04:00';
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

let warnedAbout: string | null = null;

/** First moment after the promo (a fresh Date on every call, so no caller can move the shared cutoff by mutating it). */
export function qrPromoEndsAt(): Date {
  const raw = process.env.LEGO_QR_PROMO_UNTIL?.trim();
  if (raw) {
    const ms = ISO_WITH_OFFSET.test(raw) ? Date.parse(raw) : NaN;
    if (Number.isFinite(ms)) return new Date(ms);
    if (warnedAbout !== raw) {
      warnedAbout = raw;
      console.warn('[qrPromo] LEGO_QR_PROMO_UNTIL is not an ISO date-time with an offset (e.g. 2027-04-01T00:00:00+04:00); using the default.');
    }
  }
  return new Date(QR_PROMO_DEFAULT_ENDS_AT);
}

export function isQrPromoActive(now: Date = new Date()): boolean {
  return now.getTime() < qrPromoEndsAt().getTime();
}
