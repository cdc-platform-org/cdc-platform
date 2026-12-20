/**
 * Knowledge curator - fetching ONE public page, safely.
 * Exports: MAX_PAGE_BYTES, FETCH_TIMEOUT_MS, MAX_REDIRECTS, CuratorFetchError, FetchedPage, FetchOptions, Transport,
 *          defaultTransport, fetchPublicPage.
 *
 * The only network door of the curator agent. What it enforces, on EVERY hop (the first request and each redirect):
 *  - https on the default port, no credentials, a host name (never an IP) that is on the allow-list
 *    (urlGuard.ts) - a redirect to another site, to http or to an IP is refused;
 *  - the address the socket really connects to must be a public unicast address: the check runs inside the
 *    connection's own DNS lookup (urlSources.guardedLookup), in any IPv4/IPv6 spelling incl. IPv4-mapped, NAT64 and
 *    6to4 - so private, loopback, link-local and cloud-metadata targets are impossible and DNS rebinding has no gap;
 *  - at most MAX_REDIRECTS hops, FETCH_TIMEOUT_MS in total per request, MAX_PAGE_BYTES of body (also after
 *    decompression), and only text-like content types are read (a binary download is never pulled).
 * Two modes: `text` returns the readable text of the page, `status` only asks "does it answer 200?" and drops the body
 * (used for install links, which may point straight at a file). A 401 / 402 / 403 is reported as "needs a login or
 * blocks automated access": such pages are never used. The transport is injectable so tests need no network.
 * `anyPublicHost` (status mode ONLY) drops the allow-list but keeps every other rule on every hop, public address included: the
 * RAG hygiene (hygiene.ts) uses it to ask whether an admin's non-official link still answers, never to read the page.
 */
import dns from 'dns';
import http from 'http';
import https from 'https';
import zlib from 'zlib';
import { Readable, pipeline } from 'stream';
import { guardedLookup } from '../courseMentorAgent/sources/urlSources';
import { htmlToText } from '../courseMentorAgent/sources/fileExtractors';
import { ALLOWED_DOMAINS } from './sourceRegistry';
import { UrlGuardCode, UrlGuardError, parsePublicHttpsUrl, parsePublicHttpsUrlAnyHost } from './urlGuard';

export const MAX_PAGE_BYTES = 1_500_000;
export const FETCH_TIMEOUT_MS = 12_000;
export const MAX_REDIRECTS = 3;
const USER_AGENT = 'Mozilla/5.0 (compatible; CDC-Knowledge-Curator/1.0)';
const TEXT_TYPES = ['text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown'];

export type FetchErrorCode = UrlGuardCode | 'HTTP_ERROR' | 'LOGIN_WALL' | 'TOO_MANY_REDIRECTS' | 'TOO_LARGE' | 'BAD_CONTENT_TYPE' | 'TIMEOUT' | 'PRIVATE_ADDRESS' | 'NETWORK';

export class CuratorFetchError extends Error {
  constructor(public readonly code: FetchErrorCode, message: string, public readonly status: number | null = null) {
    super(message);
    this.name = 'CuratorFetchError';
  }
}

export interface FetchedPage {
  requestedUrl: string;
  /** The address of the last hop (every hop was checked against the allow-list). */
  finalUrl: string;
  status: number;
  contentType: string;
  bytes: number;
  /** Readable text (mode "text"); null in mode "status". */
  text: string | null;
}

export interface FetchOptions {
  mode: 'text' | 'status';
  allowedDomains?: readonly string[];
  /** Any host (status mode only, refused otherwise): https, default port, no IP literal, public address - on every hop. */
  anyPublicHost?: boolean;
  maxBytes?: number;
  timeoutMs?: number;
}

export interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Readable;
}
export type Transport = (url: URL, timeoutMs: number) => Promise<RawResponse>;

export const defaultTransport: Transport = (url, timeoutMs) =>
  new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        lookup: guardedLookup as unknown as typeof dns.lookup,
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1', 'accept-encoding': 'gzip, deflate, br' },
        signal: AbortSignal.timeout(timeoutMs),
      },
      (res) => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: res })
    );
    req.on('error', reject);
    req.end();
  });

// Reads the body (decompressed when the server compressed it) up to maxBytes within timeoutMs IN TOTAL. The decoder is joined to the
// socket with stream.pipeline, so when the connection is aborted or stalls the decoder is destroyed too and the read can never hang
// (a bare .pipe() leaves the decoder open forever when the source is destroyed without an "end"), and one deadline covers the whole read.
async function readBody(res: RawResponse, maxBytes: number, timeoutMs: number): Promise<Buffer> {
  const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
  const decoder = encoding === 'gzip' || encoding === 'x-gzip' ? zlib.createGunzip() : encoding === 'deflate' ? zlib.createInflate() : encoding === 'br' ? zlib.createBrotliDecompress() : null;
  if (decoder) pipeline(res.body, decoder, () => undefined);
  const source: Readable = decoder ?? res.body;
  const late = Object.assign(new Error('The page did not finish in time.'), { name: 'TimeoutError' });
  const timer = setTimeout(() => {
    res.body.destroy(late);
    source.destroy(late);
  }, timeoutMs);
  const parts: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of source) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      size += buf.length;
      if (size > maxBytes) {
        res.body.destroy();
        source.destroy();
        throw new CuratorFetchError('TOO_LARGE', 'The page is too large.', res.status);
      }
      parts.push(buf);
    }
  } finally {
    clearTimeout(timer);
  }
  return Buffer.concat(parts);
}

function asFetchError(err: unknown): CuratorFetchError {
  if (err instanceof CuratorFetchError) return err;
  if (err instanceof UrlGuardError) return new CuratorFetchError(err.code, err.message);
  const code = (err as { code?: string } | null)?.code;
  const name = (err as { name?: string } | null)?.name;
  if (code === 'EPRIVATEADDR') return new CuratorFetchError('PRIVATE_ADDRESS', 'The address behind this host is not public.');
  if (name === 'TimeoutError' || name === 'AbortError' || code === 'ETIMEDOUT') return new CuratorFetchError('TIMEOUT', 'The page did not answer in time.');
  return new CuratorFetchError('NETWORK', err instanceof Error ? err.message : 'Network error.');
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

export async function fetchPublicPage(rawUrl: string, options: FetchOptions, transport: Transport = defaultTransport): Promise<FetchedPage> {
  const allowed = options.allowedDomains ?? ALLOWED_DOMAINS;
  const maxBytes = options.maxBytes ?? MAX_PAGE_BYTES;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const parse = (raw: string) => (options.anyPublicHost ? parsePublicHttpsUrlAnyHost(raw) : parsePublicHttpsUrl(raw, allowed));
  try {
    // A non-official page is only ever asked "are you there?": its text is never read into the knowledge base.
    if (options.anyPublicHost && options.mode !== 'status') throw new CuratorFetchError('NOT_ALLOWED', 'Any-host fetches are status-only.');
    let url = parse(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await transport(url, timeoutMs);
      const location = res.headers.location;
      if (REDIRECT_STATUS.has(res.status) && location) {
        res.body.resume();
        url = parse(new URL(location, url).href); // every hop meets the same rules
        continue;
      }
      if ([401, 402, 403, 407].includes(res.status)) {
        res.body.resume();
        throw new CuratorFetchError('LOGIN_WALL', `HTTP ${res.status}: the page needs a login or blocks automated access.`, res.status);
      }
      if (res.status < 200 || res.status >= 300) {
        res.body.resume();
        throw new CuratorFetchError('HTTP_ERROR', `HTTP ${res.status}`, res.status);
      }
      const contentType = String(res.headers['content-type'] ?? '').toLowerCase();
      if (options.mode === 'status') {
        res.body.destroy();
        return { requestedUrl: rawUrl, finalUrl: url.href, status: res.status, contentType, bytes: 0, text: null };
      }
      if (!TEXT_TYPES.some((type) => contentType.startsWith(type))) {
        res.body.destroy();
        throw new CuratorFetchError('BAD_CONTENT_TYPE', `Not a text page (${contentType || 'unknown type'}).`, res.status);
      }
      if (Number(res.headers['content-length'] ?? 0) > maxBytes) {
        res.body.destroy();
        throw new CuratorFetchError('TOO_LARGE', 'The page is too large.', res.status);
      }
      const body = await readBody(res, maxBytes, timeoutMs);
      const raw = body.toString('utf8');
      const text = contentType.startsWith('text/plain') || contentType.startsWith('text/markdown') ? raw.trim() : htmlToText(raw);
      return { requestedUrl: rawUrl, finalUrl: url.href, status: res.status, contentType, bytes: body.length, text };
    }
    throw new CuratorFetchError('TOO_MANY_REDIRECTS', 'Too many redirects.');
  } catch (err) {
    throw asFetchError(err);
  }
}
