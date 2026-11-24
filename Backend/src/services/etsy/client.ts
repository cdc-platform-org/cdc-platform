/**
 * Etsy Open API v3 client for the shop publisher: auth headers, the shared
 * rate limiter (5 QPS + daily cap), Retry-After on 429, one token refresh
 * on 401, JSON and multipart bodies.
 * Exports: EtsyApiError, etsyRequest, EtsyRequestOptions.
 */
import { etsyApiKeyHeader, etsyApiLimiter } from '../trendIntel/sources/etsy';
import { ApiLimiter } from '../trendIntel/limiter';
import { getEtsyAccessToken } from './oauth';

const API = 'https://api.etsy.com/v3/application';
const MAX_429_RETRIES = 4;

export class EtsyApiError extends Error {
  constructor(readonly status: number, message: string, readonly body?: unknown) {
    super(message);
    this.name = 'EtsyApiError';
  }
}

export interface EtsyRequestOptions {
  json?: unknown;
  form?: FormData;
  // Path may contain ":shop_id", replaced with the connected shop.
  fetchImpl?: typeof fetch;
  limiter?: ApiLimiter;
  sleep?: (ms: number) => Promise<void>;
}

function retryAfterMs(res: Response, attempt: number): number {
  const h = res.headers.get('retry-after');
  const s = h ? Number(h) : NaN;
  return Number.isFinite(s) ? s * 1000 : Math.min(30_000, 1000 * 2 ** attempt);
}

export async function etsyRequest<T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, opts: EtsyRequestOptions = {}): Promise<T> {
  const doFetch = opts.fetchImpl ?? fetch;
  const limiter = opts.limiter ?? etsyApiLimiter;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let auth = await getEtsyAccessToken({ fetchImpl: opts.fetchImpl });
  let refreshed = false;
  for (let attempt = 0; ; attempt++) {
    await limiter.take();
    const headers: Record<string, string> = { 'x-api-key': etsyApiKeyHeader() ?? '', Authorization: `Bearer ${auth.token}`, Accept: 'application/json' };
    let body: string | FormData | undefined;
    if (opts.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.json);
    } else if (opts.form) body = opts.form; // fetch sets the multipart boundary
    const res = await doFetch(`${API}${path.replace(':shop_id', auth.shopId)}`, { method, headers, body });
    if (res.status === 401 && !refreshed) {
      refreshed = true;
      auth = await getEtsyAccessToken({ force: true, fetchImpl: opts.fetchImpl });
      continue;
    }
    if (res.status === 429 && attempt < MAX_429_RETRIES) {
      await sleep(retryAfterMs(res, attempt));
      continue;
    }
    const text = await res.text();
    let data: unknown = undefined;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const msg = (data as { error?: string })?.error ?? (typeof data === 'string' ? data.slice(0, 200) : '');
      throw new EtsyApiError(res.status, `Etsy ${method} ${path.split('?')[0]} failed (HTTP ${res.status}): ${msg}`, data);
    }
    return data as T;
  }
}
