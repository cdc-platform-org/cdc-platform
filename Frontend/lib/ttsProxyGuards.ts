// Guards for the Azure read-aloud proxy pages/api/tts.ts (non-Georgian narration; Georgian is Gemini on the API, see
// src/utils/georgianVoicePolicy.ts). Every request there is a paid Azure Speech call, so it must not be open to anonymous callers:
//  - createSessionVerifier: the caller's Bearer token must be a live CDC session. The Next app has no JWT secret, so the API decides
//    (GET /auth/me runs the same checkSession as every authenticated route: signature, expiry, password-change revocation). A good
//    answer is cached for a minute per token hash, so one narration (several chunks) costs one lookup; a refused token is not cached.
//  - createFixedWindowLimiter: request caps per user. There is deliberately no per-IP cap: anonymous requests are refused without any
//    lookup, a junk token costs one lookup the caller could make against the public GET /auth/me directly, and an IP bucket would let
//    anyone behind a shared address (a classroom NAT, a Cloudflare edge) lock the other readers out with junk tokens.
//  - createDailyBudget: Azure characters per server day for the whole instance, a ceiling that free accounts cannot multiply.
// Trade-off: all of them live in this function instance's memory. Vercel runs several instances and recycles them, so the caps hold per
// instance (an abuser spread over N warm instances gets up to N x the cap) and a revoked session can keep working for up to a minute
// on an instance that cached it. An exact cap would need a shared store (Redis/KV), which this app does not have.
// No local imports on purpose: lib/__tests__/ttsProxy.test.ts loads this file with Node's own test runner.
import { createHash } from 'node:crypto';

export type ProxySession =
  | { kind: 'none' } // no Bearer header: signed out
  | { kind: 'invalid' } // the API refused the token (bad, expired, revoked, account gone)
  | { kind: 'unavailable' } // the API could not be asked (network, timeout, 5xx): fail closed, like Backend checkSession
  | { kind: 'ok'; userId: string };

export type LimitResult = { ok: true } | { ok: false; retryAfterSec: number };

/** The token of an `Authorization: Bearer <token>` header, or null. */
export function bearerToken(header: string | string[] | undefined): string | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value?.startsWith('Bearer ')) return null;
  const token = value.slice('Bearer '.length).trim();
  return token || null;
}

export function createSessionVerifier(options: {
  apiBase: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  ttlMs?: number;
  maxEntries?: number;
  timeoutMs?: number;
}) {
  const { apiBase, fetchImpl = (...args: Parameters<typeof fetch>) => fetch(...args), now = Date.now, ttlMs = 60_000, maxEntries = 5_000, timeoutMs = 5_000 } = options;
  const cache = new Map<string, { userId: string; expiresAt: number }>();
  // Parallel chunk requests with the same new token share one lookup instead of each asking the API.
  const pending = new Map<string, Promise<ProxySession>>();

  async function ask(token: string): Promise<ProxySession> {
    let response: Response;
    try {
      response = await fetchImpl(`${apiBase}/auth/me`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      return { kind: 'unavailable' };
    }
    if (response.status === 401 || response.status === 403 || response.status === 404) return { kind: 'invalid' };
    if (!response.ok) return { kind: 'unavailable' };
    const body = (await response.json().catch(() => null)) as { user?: { id?: unknown } } | null;
    const userId = body?.user?.id;
    return typeof userId === 'string' && userId ? { kind: 'ok', userId } : { kind: 'unavailable' };
  }

  return async function verify(authorization: string | string[] | undefined): Promise<ProxySession> {
    const token = bearerToken(authorization);
    if (!token) return { kind: 'none' };
    // Only a hash of the token is kept in memory.
    const key = createHash('sha256').update(token).digest('hex');
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now()) return { kind: 'ok', userId: hit.userId };
    if (hit) cache.delete(key);
    let lookup = pending.get(key);
    if (!lookup) {
      lookup = ask(token).finally(() => pending.delete(key));
      pending.set(key, lookup);
    }
    const session = await lookup;
    if (session.kind === 'ok') {
      // Map keeps insertion order: past the cap the oldest entry goes first.
      if (cache.size >= maxEntries) cache.delete(cache.keys().next().value as string);
      cache.set(key, { userId: session.userId, expiresAt: now() + ttlMs });
    }
    return session;
  };
}

/** At most `max` hits per key in each `windowMs` window (fixed window: up to 2 x max can pass around a window edge). */
export function createFixedWindowLimiter(options: { max: number; windowMs: number; now?: () => number; maxKeys?: number }) {
  const { max, windowMs, now = Date.now, maxKeys = 20_000 } = options;
  const windows = new Map<string, { count: number; resetAt: number }>();
  return {
    hit(key: string): LimitResult {
      const at = now();
      const current = windows.get(key);
      if (!current || current.resetAt <= at) {
        if (!current && windows.size >= maxKeys) {
          // A flood of new keys (spoofed IPs) must not grow memory without end: drop finished windows, then the oldest one.
          for (const [k, w] of windows) if (w.resetAt <= at) windows.delete(k);
          if (windows.size >= maxKeys) windows.delete(windows.keys().next().value as string);
        }
        windows.set(key, { count: 1, resetAt: at + windowMs });
        return { ok: true };
      }
      if (current.count >= max) return { ok: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - at) / 1000)) };
      current.count += 1;
      return { ok: true };
    },
  };
}

/**
 * A per-server-day amount (Azure characters) for this instance. `reserve` before the paid call holds the amount, so requests already
 * in flight cannot all pass against the same remainder; `release` after it counts the amount only when the provider returned audio
 * (as the API's read-aloud budget does). `secondsToNextDay` is the Retry-After of a refusal.
 */
export function createDailyBudget(limit: number, now: () => number = Date.now) {
  let day = '';
  let used = 0;
  let inFlight = 0;
  const rollOver = () => {
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) { day = today; used = 0; }
  };
  return {
    reserve(amount: number): boolean {
      rollOver();
      if (used + inFlight + amount > limit) return false;
      inFlight += amount;
      return true;
    },
    release(amount: number, succeeded: boolean): void {
      inFlight = Math.max(0, inFlight - amount);
      if (!succeeded) return;
      rollOver();
      used += amount;
    },
    secondsToNextDay(): number {
      const at = now();
      const midnight = new Date(at);
      midnight.setUTCHours(24, 0, 0, 0);
      return Math.max(1, Math.ceil((midnight.getTime() - at) / 1000));
    },
    snapshot: () => ({ day, used, inFlight }),
  };
}
