/**
 * Aia demo — the code-side backstop for the wording rules the prompt only ASKS for:
 * no prices, discounts or free periods ("the CDC team announces the pricing", see
 * config/courseCopyStandards.ts) and no web addresses in what Aia says or writes.
 * Exports: normalizeForCheck, hasForbiddenClaims, hasWebAddress.
 *
 * The model answers in any of the nine site languages, so the checks cover currency
 * symbols and words, "N%" next to a discount word, and "free" next to a period word in
 * every one of them, with or without digits (a spoken answer spells numbers out). Text is
 * NFKC-normalised and stripped of zero-width characters first, so full-width digits or an
 * invisible character cannot slip a price through. It is a backstop, not a proof: a hit
 * makes askMetered retry once with the reason, and a second hit is an error, so a price
 * never reaches the guest's screen or the voice.
 */
import { findForbiddenCopy } from '../../config/courseCopyStandards';

export function normalizeForCheck(text: string): string {
  return text.normalize('NFKC').replace(/[​-‍⁠﻿­]/g, '');
}

const SYMBOLS = '₾$€£¥₺₴֏₼';
// Only the codes that cannot be mistaken for another word (not TRY, AMD, ...): "GEL" alone is matched case-sensitively below.
const CODES = 'GEL|USD|EUR|GBP';

// Letters/digits on either side mean "inside another word" (JS \b does not understand Georgian or Armenian).
const solo = (alternatives: string) => `(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`;

const PRICE_WITH_NUMBER = new RegExp(`\\d\\s*(?:[${SYMBOLS}]|${CODES})(?![\\p{L}])|[${SYMBOLS}]\\s*\\d`, 'iu');
// Local currency abbreviations and "50-ლარიანი" style compounds after a number (case-sensitive: "tl" or "amd" can be words).
const LOCAL_PRICE = /\d[\s-]*(?:грн|TL|AZN|AMD|UAH|TRY|դրամ|ლარ)(?![\p{L}])|\d[\s-]*ლარ\p{L}*/u;

// A currency NAME on its own is already a price talk, even when the number is spelled out.
const CURRENCY_WORDS = new RegExp(
  solo(
    [
      'ლარ(?:ი|ის|ს|ით|ად|ზე|ში|მდე)?', 'დოლარ(?:ი|ის|ს|ით|ად|ზე|ში)?', 'ევრო(?:ს|თი)?',
      'lari', 'dollars?', 'euros?', 'dólar(?:es)?', 'dolar(?:es|ı|a)?', 'avro', 'manat(?:ı|a)?', 'liras?',
      'грив(?:ня|ні|ню|ни|ень|нею|нях)', 'долар(?:а|и|ів|ах)?', 'євро', 'лари',
      'դոլար(?:ը|ի|ով)?', 'եվրո', 'լարի', 'դրամ(?:ը|ի|ով)?',
    ].join('|')
  ),
  'iu'
);
const CURRENCY_CODE = /(?<![\p{L}\p{N}])(?:GEL|USD|EUR|GBP)(?![\p{L}\p{N}])/u; // upper case only: "gel" is also a word

const DISCOUNT_WORDS = 'ფასდაკლებ\\p{L}*|discounts?|rabatt\\p{L}*|descuento\\p{L}*|réduction\\p{L}*|remise\\p{L}*|rabais|знижк\\p{L}*|indirim\\p{L}*|զեղչ\\p{L}*|endirim\\p{L}*';
const PERCENT = '(?:\\d\\s*%|%\\s*\\d)'; // Turkish writes the sign first: "%20"
const DISCOUNT = new RegExp(`(?:${DISCOUNT_WORDS}).{0,40}${PERCENT}|${PERCENT}.{0,40}(?:${DISCOUNT_WORDS})`, 'iu');

// "Free" words that only mean "free of charge" (English "free" is handled separately below: "free to study" is not a price).
const FREE_WORDS =
  'უფასო\\p{L}*|kostenlos\\p{L}*|gratis|gratuit\\p{L}*|gratuito\\p{L}*|безкоштовн\\p{L}*|даром|ücretsiz|bedava|անվճար\\p{L}*|pulsuz';
const PERIOD_WORDS =
  'trial|period|' +
  'საცდელ\\p{L}*|დღე\\p{L}*|კვირ\\p{L}*|თვე\\p{L}*|' +
  'Probe\\p{L}*|Tage?|Wochen?|Monate?|' +
  'prueba|días?|semanas?|mes(?:es)?|' +
  'essai|jours?|semaines?|mois|' +
  'пробн\\p{L}*|ден\\p{L}*|дн\\p{L}*|тиж\\p{L}*|місяц\\p{L}*|' +
  'deneme|gün\\p{L}*|hafta\\p{L}*|ay|' +
  'փորձ\\p{L}*|օր\\p{L}*|շաբաթ\\p{L}*|ամիս\\p{L}*|' +
  'sınaq|həftə\\p{L}*';
const FREE_PERIOD = new RegExp(`(?<![\\p{L}\\p{N}])(?:${FREE_WORDS})(?![\\p{L}\\p{N}]).{0,40}(?<![\\p{L}\\p{N}])(?:${PERIOD_WORDS})(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?:${PERIOD_WORDS}).{0,40}(?<![\\p{L}\\p{N}])(?:${FREE_WORDS})(?![\\p{L}\\p{N}])`, 'iu');

// English: "free of charge", "for free", "free trial/access/lessons/days...", and "(the first) month/days ... free".
const ENGLISH_FREE = /(?<![\p{L}\p{N}])(?:for\s+free|free\s+of\s+charge|free\s+(?:trial|access|period|lessons?)|(?:\d+|first|next|one|two|three|four|five|six|seven|ten|fourteen|thirty)\s+free\s+(?:days?|weeks?|months?)|free\s+for\s+(?:[\p{L}\p{N}-]+\s+){0,3}(?:days?|weeks?|months?)|(?:months?|weeks?|days?|trial)\s+(?:is\s+|are\s+)?free)(?![\p{L}\p{N}])/iu;

/** Why the text breaks the "no prices, discounts or free periods" rule; empty = fine. */
export function hasForbiddenClaims(raw: string): string[] {
  const text = normalizeForCheck(raw);
  const found = [...findForbiddenCopy(text)];
  if (PRICE_WITH_NUMBER.test(text) || LOCAL_PRICE.test(text)) found.push('price');
  if (CURRENCY_WORDS.test(text) || CURRENCY_CODE.test(text)) found.push('currency');
  if (DISCOUNT.test(text)) found.push('discount');
  if (FREE_PERIOD.test(text) || ENGLISH_FREE.test(text)) found.push('free period');
  return found;
}

// A scheme, "www.", or a bare domain of a common ending. Allowed: the platform's own cdc.org.ge and a few
// product NAMES that happen to look like domains (ASP.NET, Socket.io, Draw.io, Leonardo.Ai, Make.com...) - the
// exception only holds when the name stands alone ("cdc.org.ge.evil.com" is still a web address).
const WEB_ADDRESS = new RegExp(
  'https?:\\/\\/|www\\.|(?<![\\p{L}\\p{N}@.-])' +
    '(?!(?:cdc\\.org\\.ge|asp\\.net|ado\\.net|vb\\.net|ml\\.net|socket\\.io|draw\\.io|leonardo\\.ai|make\\.com)(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}]))' +
    '[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:com|net|org|io|ai|app|dev|co|me|ge|eu|ru|info)(?![\\p{L}\\p{N}])',
  'iu'
);

/** The first web address in the text (so the retry can name it), or null. */
export function findWebAddress(raw: string): string | null {
  return WEB_ADDRESS.exec(normalizeForCheck(raw))?.[0] ?? null;
}

export function hasWebAddress(raw: string): boolean {
  return findWebAddress(raw) !== null;
}
