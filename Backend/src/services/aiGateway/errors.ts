/**
 * AI gateway — error classification and retry timing.
 * Exports: GatewayErrorKind, GatewayError, classifyStatus, classifyError,
 * retryAfterFromError, backoffMs.
 *
 * Retryable: 429, 408, 5xx, network errors and timeouts. Everything else
 * (content filter, invalid request, auth, missing deployment) fails at once:
 * repeating it would fail the same way and could cost money.
 */
import { parseRetryAfterHeaders } from '../ai/azureImageService';

export type GatewayErrorKind =
  | 'RATE_LIMIT'
  | 'SERVICE'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'CONTENT_FILTER'
  | 'INVALID_REQUEST'
  | 'AUTH'
  | 'NOT_FOUND'
  | 'GAVE_UP'
  | 'UNKNOWN';

const RETRYABLE: GatewayErrorKind[] = ['RATE_LIMIT', 'SERVICE', 'TIMEOUT', 'NETWORK'];

export function isRetryableKind(kind: GatewayErrorKind): boolean {
  return RETRYABLE.includes(kind);
}

export class GatewayError extends Error {
  constructor(
    public readonly kind: GatewayErrorKind,
    message: string,
    public readonly status?: number,
    public readonly attempts = 1
  ) {
    super(message);
    this.name = 'GatewayError';
  }
  get retryable(): boolean {
    return isRetryableKind(this.kind);
  }
}

export function classifyStatus(status: number | undefined, text: string): GatewayErrorKind {
  const msg = text.toLowerCase();
  if (status === 429) return 'RATE_LIMIT';
  if (status === 408) return 'TIMEOUT';
  if (status !== undefined && status >= 500 && status < 600) return 'SERVICE';
  if (status === 400) return msg.includes('content_filter') || msg.includes('content management') || msg.includes('safety') ? 'CONTENT_FILTER' : 'INVALID_REQUEST';
  if (status === 401 || status === 403) return 'AUTH';
  if (status === 404) return 'NOT_FOUND';
  if (status === undefined && /timed? ?out|timeout|etimedout|econnaborted/.test(msg)) return 'TIMEOUT';
  if (status === undefined && /econnreset|econnrefused|enotfound|eai_again|socket|network|connection error|fetch failed/.test(msg)) return 'NETWORK';
  return 'UNKNOWN';
}

export function classifyError(err: unknown): GatewayErrorKind {
  if (err instanceof GatewayError) return err.kind;
  // Errors that already know their kind (e.g. the gateway's image failures).
  const preset = (err as { gatewayKind?: GatewayErrorKind })?.gatewayKind;
  if (preset) return preset;
  const e = err as { status?: number; code?: string; error?: { code?: string; message?: string }; message?: string };
  const text = [e?.error?.code, e?.code, e?.error?.message, e?.message].filter(Boolean).join(' ');
  return classifyStatus(typeof e?.status === 'number' ? e.status : undefined, text);
}

export function retryAfterFromError(err: unknown): number | undefined {
  return parseRetryAfterHeaders((err as { headers?: unknown })?.headers);
}

export const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_CAP_MS = 60_000;

// Exponential backoff with full jitter: attempt 1 -> up to 2 s, 2 -> 4 s,
// 3 -> 8 s … capped at 60 s.
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));
  return Math.round(random() * ceiling);
}
