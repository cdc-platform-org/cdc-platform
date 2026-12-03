/**
 * NFC card secret token + the public link built from it.
 * The token is the only "key" to a card page, so it is random (crypto.randomInt, not Math.random): 12 characters from a
 * 31-letter alphabet = ~59 bits, which cannot be guessed even without a rate limit, yet https://cdc.org.ge/c/ia-<12> is only
 * 36 bytes, under the 45 bytes the owner budgets for an NTAG213 chip.
 * Card data / DB access lives in cardService.ts; this file is pure.
 */
import { randomInt } from 'crypto';

// No i, l, o, 0, 1: the link is sometimes read out or typed from a printed card.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const TOKEN_PREFIX = 'ia-';
export const TOKEN_RANDOM_LENGTH = 12;
/** Safe NDEF payload for an NTAG213 chip (144 bytes in total, ~137 usable) is far above this; 45 is the owner's own budget. */
export const NFC_URL_MAX_BYTES = 45;

export function generateSecretToken(): string {
  let random = '';
  for (let i = 0; i < TOKEN_RANDOM_LENGTH; i += 1) random += ALPHABET[randomInt(ALPHABET.length)];
  return `${TOKEN_PREFIX}${random}`;
}

/**
 * Cheap pre-filter before a DB lookup (junk from scanners never reaches Postgres). Deliberately looser than the
 * generator so a future token format does not need a change here. Lower-cased: tokens only contain lower-case characters.
 */
export function normalizeToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const token = raw.trim().toLowerCase();
  return /^[a-z0-9-]{6,40}$/.test(token) ? token : null;
}

/** Where the public site lives. NFC_CARD_BASE_URL wins, then FRONTEND_URL (localhost in dev), then production. */
export function getNfcBaseUrl(): string {
  const raw = process.env.NFC_CARD_BASE_URL || process.env.FRONTEND_URL || 'https://cdc.org.ge';
  return raw.trim().replace(/\/+$/, '');
}

export function buildNfcUrl(token: string): string {
  return `${getNfcBaseUrl()}/c/${token}`;
}
