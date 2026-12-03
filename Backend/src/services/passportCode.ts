/**
 * @fileoverview Opaque public codes for the Digital Skill Passport QR (`CDC-PASS-…`).
 *
 * Why this exists: the code used to be `CDC-PASS-` + the user's own id, so
 * anyone who learned a user id (the public course leaderboard used to return
 * them) could compute that student's passport URL and read their records.
 * The code is now the user id passed through a keyed permutation, so it can
 * only be produced by the server, and only for a student who is logged in to
 * `GET /passport/me`. An old id-derived code decrypts to an unrelated random
 * id and simply finds no user.
 *
 * Construction: the user id is a UUID = exactly one 128-bit AES block, so the
 * code is AES-256 applied to that single block (a pseudo-random permutation of
 * the 128-bit space; ECB is only a concern for multi-block inputs, there is
 * nothing here to leak patterns across). It is deterministic on purpose — the
 * student's QR/link stays stable and no database column is needed. Codes are
 * not authenticated; they don't need to be, because a forged value either
 * fails the format check or decrypts to an id that no user has.
 *
 * Lives elsewhere: what the public page shows is in `digitalPassportService.ts`.
 * Not covered: per-student revoke/opt-out (needs a stored flag or version, i.e.
 * a schema change); today the only global switch is changing PASSPORT_CODE_SECRET.
 */

import { createCipheriv, createDecipheriv, createHmac } from 'crypto';
import { PASSPORT_CODE_SECRET } from '../utils/env';

const CODE_PREFIX = 'CDC-PASS-';
const CODE_PATTERN = /^CDC-PASS-([0-9a-f]{32})$/i;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Domain-separated 256-bit key, so the raw secret is never used as a cipher key
// directly and the same secret could safely serve another purpose.
const passportKey = createHmac('sha256', PASSPORT_CODE_SECRET).update('cdc-passport-code-v1').digest();

function permute(block: Buffer, direction: 'encrypt' | 'decrypt'): Buffer {
  const cipher = direction === 'encrypt'
    ? createCipheriv('aes-256-ecb', passportKey, null)
    : createDecipheriv('aes-256-ecb', passportKey, null);
  cipher.setAutoPadding(false); // exactly one 16-byte block in, one out
  return Buffer.concat([cipher.update(block), cipher.final()]);
}

function uuidFromBytes(bytes: Buffer): string {
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Public passport code for a user. Throws for ids that are not UUIDs (fail closed). */
export function buildPassportCode(userId: string): string {
  if (!UUID_PATTERN.test(userId)) throw new Error('Passport codes require a UUID user id.');
  const block = Buffer.from(userId.replace(/-/g, ''), 'hex');
  return `${CODE_PREFIX}${permute(block, 'encrypt').toString('hex').toUpperCase()}`;
}

/**
 * The user id a code stands for, or null when the code is malformed. A non-null
 * result only means "well-formed": the caller still has to find that user.
 * Old `CDC-PASS-<userId>` links and the legacy 10-hex short links never pass
 * the second step, because decrypting them yields an unrelated random id.
 */
export function resolveUserIdFromPassportCode(code: string): string | null {
  const match = CODE_PATTERN.exec(code);
  if (!match) return null;
  return uuidFromBytes(permute(Buffer.from(match[1], 'hex'), 'decrypt'));
}
