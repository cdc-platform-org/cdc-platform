// Etsy order number cleanup for the hidden /etsy/<slug> unlock form.
//
// Buyers copy the number from an email or from Etsy ("Order #3123456789",
// "3 123 456 789", a whole sentence, even the order URL), so the form accepts
// those and sends the plain digits. The Backend applies the same rules again
// (Backend/src/services/marketplace/etsyAccessService.ts -> normalizeOrderNumber),
// and both test files share one case table so the two cannot drift apart.
// Run the tests: node --test src/utils/__tests__/etsyOrderNumber.test.ts

export const ETSY_ORDER_MIN_DIGITS = 6;
export const ETSY_ORDER_MAX_DIGITS = 12;

// Zero-width characters and soft hyphens that survive copy/paste from emails.
const INVISIBLE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;
// What may sit around or inside a bare number: "#", "No.", spaces, dashes, dots.
const DECORATION = /[\s.,'\u2019\u2013\u2014_#\u2116:-]/g;
// Digit groups joined by ONE separator: "3 123 456 789", "3,123,456,789".
const GROUPED_NUMBER = /\d+(?:[ .,'\u2019\u2013\u2014_-]\d+)*/g;
// A lone 9-10 digit run, the shape of every order number Etsy issues today.
// (No lookbehind: older Safari fails to parse it and would break the page.)
const TYPICAL_ORDER = /(?:^|\D)(\d{9,10})(?!\d)/;

function inRange(digits: string): boolean {
  return digits.length >= ETSY_ORDER_MIN_DIGITS && digits.length <= ETSY_ORDER_MAX_DIGITS;
}

/**
 * Returns the order number as plain digits, or null when the text does not
 * contain a plausible one (6-12 digits; Etsy's are 10 today).
 *  - "#3123456789", " 3123 456 789 ", "３１２３４５６７８９" -> "3123456789"
 *  - "Order #3123456789 (2 items)" -> "3123456789" (the number inside the text)
 */
export function normalizeEtsyOrderNumber(raw: unknown): string | null {
  const text = String(raw ?? '')
    .slice(0, 500)
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .trim();
  if (!text) return null;

  // Only a number plus decoration: every digit belongs to it, however grouped.
  const bare = text.replace(DECORATION, '');
  if (/^\d+$/.test(bare)) return inRange(bare) ? bare : null;

  // Mixed with other text (a pasted sentence or link): a lone 9-10 digit run
  // wins over dates and counts, otherwise the first grouped number that fits.
  const typical = text.match(TYPICAL_ORDER);
  if (typical) return typical[1];
  for (const match of text.matchAll(GROUPED_NUMBER)) {
    const digits = match[0].replace(/\D/g, '');
    if (inRange(digits)) return digits;
  }
  return null;
}

/**
 * Live cleanup while the buyer types or pastes: keeps digits and light
 * separators, and pulls the number out of pasted sentences. Bounded in length
 * so a long paste cannot push the digits out of the field.
 */
export function cleanEtsyOrderInput(raw: string): string {
  const text = raw.slice(0, 500).normalize('NFKC').replace(INVISIBLE, '');
  const bare = text.replace(DECORATION, '');
  if (/^\d*$/.test(bare)) return text.replace(/[#\u2116:]/g, '').slice(0, 24);
  return normalizeEtsyOrderNumber(text) ?? bare.replace(/\D/g, '').slice(0, ETSY_ORDER_MAX_DIGITS);
}

/**
 * Same address check the API runs (normalizeEmail in etsyAccessService.ts), so
 * a typo is caught in the form instead of using up one of the 10 unlock
 * attempts per 15 minutes.
 */
export function normalizeEtsyEmail(raw: unknown): string | null {
  const email = String(raw ?? '').trim().toLowerCase();
  return /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(email) ? email : null;
}
