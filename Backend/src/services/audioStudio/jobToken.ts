/**
 * Stateless stem-job tokens. The browser holds a token that names the worker's job, the user it belongs to, the credit-ledger
 * row to give back if the job fails, and when it expires, signed with HMAC-SHA256 so it cannot be forged or edited. The server
 * keeps no job table: every status or download request re-checks the token and then asks the worker.
 * Not here: talking to the worker (stemsWorker.ts), the routes (routes/audioStudio.ts).
 */
import { createHmac, timingSafeEqual } from 'crypto';

export interface JobClaims {
  /** The worker's own id of the job. */
  w: string;
  /** The user who started it (and the only one who may use the token). */
  u: string;
  /** Ledger row of the credits spent; null for the team (never charged). */
  l: string | null;
  /** Expiry, ms since the epoch. */
  e: number;
}

/** What a worker job id may look like: it is put into a URL path, so nothing else is ever accepted. */
export const WORKER_JOB_ID = /^[A-Za-z0-9_-]{6,80}$/u;

const DOMAIN = 'audio-studio-job.v1.';

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(DOMAIN + payload).digest('base64url');
}

export function signJob(claims: JobClaims, secret: string): string {
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

/** The claims of a genuine, unexpired token, or null for anything else (forged, edited, malformed, expired). */
export function verifyJob(token: string, secret: string, now = Date.now()): JobClaims | null {
  if (typeof token !== 'string' || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<JobClaims>;
    if (typeof claims.w !== 'string' || !WORKER_JOB_ID.test(claims.w)) return null;
    if (typeof claims.u !== 'string' || !claims.u) return null;
    if (claims.l !== null && typeof claims.l !== 'string') return null;
    if (typeof claims.e !== 'number' || !Number.isFinite(claims.e) || claims.e <= now) return null;
    return { w: claims.w, u: claims.u, l: claims.l ?? null, e: claims.e };
  } catch {
    return null;
  }
}
