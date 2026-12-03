// Gift card purchase limits shown on /gift-cards. They mirror
// Backend/src/services/payments/giftCardService.ts (GIFT_CARD_MIN_GEL,
// GIFT_CARD_MAX_GEL, GIFT_CARD_PRESETS_GEL): the server is the one that
// enforces them, this file only decides what the UI offers and prefills.
import type { GiftCardDesign } from '../../services/giftCardService';

export const GIFT_MIN_GEL = 20;
export const GIFT_MAX_GEL = 5000;
export const GIFT_PRESETS_GEL = [50, 100, 200, 300, 500];
// The preset that covers one full course — flagged "popular" in the picker.
export const GIFT_POPULAR_GEL = 300;
export const GIFT_DESIGNS: GiftCardDesign[] = ['classic', 'birthday', 'celebration', 'kids'];

/** Keeps a product price (e.g. from a "Gift this" button) inside what can be bought. */
export function clampGiftAmount(gel: number): number {
  return Math.min(GIFT_MAX_GEL, Math.max(GIFT_MIN_GEL, gel));
}

/**
 * Parses what the buyer typed into the "other amount" box. Accepts 20, 20.5,
 * 20,50 (at most two decimals) and returns null for anything else or an
 * amount outside the allowed range.
 */
export function parseGiftAmount(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d+([.,]\d{1,2})?$/.test(text)) return null;
  const gel = Number(text.replace(',', '.'));
  return gel >= GIFT_MIN_GEL && gel <= GIFT_MAX_GEL ? gel : null;
}

/** 300 -> "300", 20.5 -> "20.50" (the card shows whole lari without decimals). */
export function formatGiftAmount(gel: number): string {
  return Number.isInteger(gel) ? String(gel) : gel.toFixed(2);
}
