/**
 * @fileoverview Signed unsubscribe tokens for update e-mails (RFC 8058 one-click + the /unsubscribe page).
 *
 * A token is `base64url(payload).base64url(HMAC-SHA256(key, base64url(payload)))` where the payload is only
 * { u: userId, p: "email_updates_unsubscribe", exp }. It carries no e-mail address and no other claim, so it can
 * be used for exactly one thing: switching THAT user's update e-mails off or on again. Nobody can build a token
 * for another user without the key; the signature is compared in constant time.
 *
 * Key: HMAC(EMAIL_UPDATES_SECRET, 'cdc-email-updates-unsubscribe-v1') — same domain-separation idea as
 * services/passportCode.ts, so the raw server secret is never used as the signing key.
 * Expiry: 400 days, because the link lives in inboxes for a long time and an old mail must still work
 * (Gmail/Yahoo expect the unsubscribe to keep working). Lives elsewhere: what the link does is in preferences.ts.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import { EMAIL_UPDATES_SECRET } from '../../utils/env';

export const UNSUBSCRIBE_PURPOSE = 'email_updates_unsubscribe';
export const UNSUBSCRIBE_TOKEN_TTL_MS = 400 * 24 * 60 * 60 * 1000;

const MAX_TOKEN_LENGTH = 512;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const signingKey = createHmac('sha256', EMAIL_UPDATES_SECRET).update('cdc-email-updates-unsubscribe-v1').digest();

export type UnsubscribeTokenResult =
  | { ok: true; userId: string }
  // malformed → HTTP 400; every other failure → HTTP 403 (nothing about the cause is useful to an attacker).
  | { ok: false; reason: 'malformed' | 'bad_signature' | 'wrong_purpose' | 'expired' };

function sign(body: string): Buffer {
  return createHmac('sha256', signingKey).update(body).digest();
}

export function signUnsubscribeToken(userId: string, nowMs: number = Date.now()): string {
  const payload = { u: userId, p: UNSUBSCRIBE_PURPOSE, exp: Math.floor((nowMs + UNSUBSCRIBE_TOKEN_TTL_MS) / 1000) };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body).toString('base64url')}`;
}

export function verifyUnsubscribeToken(token: unknown, nowMs: number = Date.now()): UnsubscribeTokenResult {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 2 || !BASE64URL.test(parts[0]) || !BASE64URL.test(parts[1])) return { ok: false, reason: 'malformed' };
  const [body, signature] = parts;

  const given = Buffer.from(signature, 'base64url');
  const expected = sign(body);
  // timingSafeEqual throws on a length mismatch, so compare lengths first (the length of an HMAC is public).
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: 'bad_signature' };

  let payload: { u?: unknown; p?: unknown; exp?: unknown };
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (payload.p !== UNSUBSCRIBE_PURPOSE) return { ok: false, reason: 'wrong_purpose' };
  if (typeof payload.exp !== 'number' || payload.exp * 1000 < nowMs) return { ok: false, reason: 'expired' };
  if (typeof payload.u !== 'string' || !UUID.test(payload.u)) return { ok: false, reason: 'malformed' };
  return { ok: true, userId: payload.u };
}
