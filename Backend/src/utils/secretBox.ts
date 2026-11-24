/**
 * Encryption at rest for third-party integration secrets (OAuth tokens,
 * PKCE verifiers) stored in the database.
 * Exports: sealSecret, openSecret, isEncryptionKeyConfigured.
 *
 * AES-256-GCM, payload = base64(iv[12] | tag[16] | ciphertext), prefixed
 * "v1:" so the format can change later. Key: INTEGRATION_ENCRYPTION_KEY
 * (32 bytes as 64 hex chars or base64). Without it a key is derived from
 * JWT_SECRET so the feature still works, but then rotating JWT_SECRET makes
 * stored tokens unreadable (the integration just has to be reconnected) —
 * set the dedicated key in production.
 */
import crypto from 'crypto';

let cached: Buffer | null = null;

function parseKey(raw: string): Buffer | null {
  const v = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(v)) return Buffer.from(v, 'hex');
  const b = Buffer.from(v, 'base64');
  return b.length === 32 ? b : null;
}

export function isEncryptionKeyConfigured(): boolean {
  return !!(process.env.INTEGRATION_ENCRYPTION_KEY && parseKey(process.env.INTEGRATION_ENCRYPTION_KEY));
}

function key(): Buffer {
  if (cached) return cached;
  const dedicated = process.env.INTEGRATION_ENCRYPTION_KEY ? parseKey(process.env.INTEGRATION_ENCRYPTION_KEY) : null;
  if (process.env.INTEGRATION_ENCRYPTION_KEY && !dedicated) throw new Error('INTEGRATION_ENCRYPTION_KEY must be 32 bytes (64 hex chars or base64).');
  const fallback = process.env.JWT_SECRET;
  if (!dedicated && !fallback) throw new Error('No encryption key: set INTEGRATION_ENCRYPTION_KEY.');
  cached = dedicated ?? crypto.createHash('sha256').update(`cdc-integration-secrets:${fallback}`).digest();
  return cached;
}

/** Tests only. */
export function __resetSecretBoxKey(): void {
  cached = null;
}

export function sealSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64')}`;
}

export function openSecret(sealed: string): string {
  if (!sealed.startsWith('v1:')) throw new Error('Unknown secret format.');
  const raw = Buffer.from(sealed.slice(3), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}
