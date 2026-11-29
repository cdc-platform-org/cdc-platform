// Knowledge curator: the only network door. Every rule is tested with a stub transport (no network): https and allow-list
// on every hop, redirects, login walls, size / type limits, binary downloads - plus one check that the real transport
// connects through the guarded DNS lookup (the private-address check) and never skips it.
import https from 'https';
import { EventEmitter } from 'events';
import zlib from 'zlib';
import { Readable } from 'stream';
import { guardedLookup } from '../../courseMentorAgent/sources/urlSources';
import { CuratorFetchError, RawResponse, Transport, defaultTransport, fetchPublicPage } from '../curatorFetch';

const ALLOWED = ['www.python.org', 'python.org', 'nodejs-like.python.org', 'figma.com']; // exact host names, like the registry's
const page = (status: number, headers: Record<string, string>, body = ''): RawResponse => ({ status, headers, body: Readable.from([Buffer.from(body)]) });
const html = (text: string) => page(200, { 'content-type': 'text/html; charset=utf-8' }, `<html><body><main><h1>${text}</h1><p>${'Readable text of the official page. '.repeat(20)}</p></main></body></html>`);

/** A transport that serves a fixed script of responses and remembers the URLs it was asked for. */
function script(responses: RawResponse[]): { transport: Transport; urls: string[] } {
  const urls: string[] = [];
  let i = 0;
  return {
    urls,
    transport: async (url) => {
      urls.push(url.href);
      return responses[Math.min(i++, responses.length - 1)];
    },
  };
}
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (err) {
    return err instanceof CuratorFetchError ? err.code : 'OTHER';
  }
  return 'OK';
};
const opts = { mode: 'text' as const, allowedDomains: ALLOWED };

describe('fetchPublicPage: allowed pages', () => {
  it('returns the readable text of an https page on an allow-listed host', async () => {
    const { transport } = script([html('Install Python')]);
    const result = await fetchPublicPage('https://www.python.org/downloads/', opts, transport);
    expect(result.status).toBe(200);
    expect(result.finalUrl).toBe('https://www.python.org/downloads/');
    expect(result.text).toContain('Install Python');
    expect(result.text).toContain('Readable text of the official page.');
  });

  it('status mode answers without reading the body, for any content type (an install link may be a file)', async () => {
    const { transport } = script([page(200, { 'content-type': 'application/octet-stream' }, 'MZ-binary')]);
    const result = await fetchPublicPage('https://www.python.org/ftp/python.exe', { ...opts, mode: 'status' }, transport);
    expect(result).toMatchObject({ status: 200, text: null });
  });

  it('follows a redirect that stays on the allow-list and reports the final address', async () => {
    const { transport, urls } = script([page(301, { location: '/en/download/' }), html('Download')]);
    const result = await fetchPublicPage('https://nodejs-like.python.org/download', opts, transport);
    expect(urls).toEqual(['https://nodejs-like.python.org/download', 'https://nodejs-like.python.org/en/download/']);
    expect(result.finalUrl).toBe('https://nodejs-like.python.org/en/download/');
  });
});

describe('fetchPublicPage: refused before or between requests', () => {
  it('refuses a bad starting URL without sending any request', async () => {
    const { transport, urls } = script([html('x')]);
    for (const url of ['http://www.python.org/', 'https://evil.example/', 'https://127.0.0.1/', 'https://user:pw@www.python.org/', 'https://www.python.org:8080/']) {
      expect(await code(fetchPublicPage(url, opts, transport))).not.toBe('OK');
    }
    expect(urls).toEqual([]);
  });

  it('refuses a redirect to another site, to http, to an IP, to metadata - every hop is checked', async () => {
    for (const location of ['https://evil.example/', 'http://www.python.org/', 'https://169.254.169.254/latest/meta-data/', 'https://127.0.0.1:8443/admin', '//evil.example/x']) {
      const { transport, urls } = script([page(302, { location }), html('should never be read')]);
      expect(await code(fetchPublicPage('https://www.python.org/start', opts, transport))).toMatch(/NOT_ALLOWED|NOT_HTTPS|IP_LITERAL|BAD_PORT/);
      expect(urls).toEqual(['https://www.python.org/start']); // the second request was never made
    }
  });

  it('gives up after too many redirects', async () => {
    const { transport } = script([page(302, { location: '/again' })]);
    expect(await code(fetchPublicPage('https://www.python.org/loop', opts, transport))).toBe('TOO_MANY_REDIRECTS');
  });
});

describe('fetchPublicPage: refused answers', () => {
  it.each([401, 402, 403])('HTTP %i is "needs a login or blocks automated access" and is never used', async (status) => {
    const { transport } = script([page(status, { 'content-type': 'text/html' }, 'Sign in')]);
    expect(await code(fetchPublicPage('https://www.python.org/private', opts, transport))).toBe('LOGIN_WALL');
  });

  it('reports 404 and 500 as errors with the status', async () => {
    for (const status of [404, 410, 500]) {
      const { transport } = script([page(status, {})]);
      const err = await fetchPublicPage('https://www.python.org/x', opts, transport).catch((e) => e);
      expect(err).toBeInstanceOf(CuratorFetchError);
      expect(err).toMatchObject({ code: 'HTTP_ERROR', status });
    }
  });

  it('never pulls a binary in text mode, and refuses a page that is too large (declared or streamed)', async () => {
    expect(await code(fetchPublicPage('https://www.python.org/a.zip', opts, script([page(200, { 'content-type': 'application/zip' }, 'PK')]).transport))).toBe('BAD_CONTENT_TYPE');
    expect(await code(fetchPublicPage('https://www.python.org/big', opts, script([page(200, { 'content-type': 'text/html', 'content-length': '99999999' }, 'x')]).transport))).toBe('TOO_LARGE');
    expect(await code(fetchPublicPage('https://www.python.org/big2', { ...opts, maxBytes: 1000 }, script([page(200, { 'content-type': 'text/plain' }, 'a'.repeat(5000))]).transport))).toBe('TOO_LARGE');
  });

  it('turns a private-address refusal and a timeout from the connection into stable codes', async () => {
    const privateErr: Transport = async () => {
      throw Object.assign(new Error('private'), { code: 'EPRIVATEADDR' });
    };
    const timeout: Transport = async () => {
      throw Object.assign(new Error('late'), { name: 'TimeoutError' });
    };
    expect(await code(fetchPublicPage('https://www.python.org/', opts, privateErr))).toBe('PRIVATE_ADDRESS');
    expect(await code(fetchPublicPage('https://www.python.org/', opts, timeout))).toBe('TIMEOUT');
  });

  it('gives up on a body that stalls half way (never ends), plain or compressed - one total deadline for the whole read', async () => {
    const stalled = (encoding?: string): Transport => async () => {
      const body = new Readable({ read() { /* never ends */ } });
      body.push(encoding === 'gzip' ? zlib.gzipSync(Buffer.from(`<html><body>${'x'.repeat(5000)}</body></html>`)).subarray(0, 24) : Buffer.from('<html><body>half a page'));
      return { status: 200, headers: { 'content-type': 'text/html', ...(encoding ? { 'content-encoding': encoding } : {}) }, body };
    };
    const started = Date.now();
    expect(await code(fetchPublicPage('https://www.python.org/slow', { ...opts, timeoutMs: 150 }, stalled()))).toBe('TIMEOUT');
    expect(await code(fetchPublicPage('https://www.python.org/slow-gzip', { ...opts, timeoutMs: 150 }, stalled('gzip')))).toBe('TIMEOUT');
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('reads a compressed page and refuses one that is small compressed but huge once decompressed (a zip bomb)', async () => {
    const gz = (text: string): Transport => async () => ({ status: 200, headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' }, body: Readable.from([zlib.gzipSync(Buffer.from(text))]) });
    const result = await fetchPublicPage('https://www.python.org/gz', opts, gz(`<html><body><main>${'Compressed official text. '.repeat(30)}</main></body></html>`));
    expect(result.text).toContain('Compressed official text.');
    expect(await code(fetchPublicPage('https://www.python.org/bomb', { ...opts, maxBytes: 10_000 }, gz('a'.repeat(2_000_000))))).toBe('TOO_LARGE');
  });
});

describe('defaultTransport', () => {
  it('connects through the guarded DNS lookup (private addresses can never be reached) with a timeout signal', async () => {
    const seen: Array<{ options: https.RequestOptions }> = [];
    const spy = jest.spyOn(https, 'request').mockImplementation(((url: unknown, options: https.RequestOptions, cb: (res: unknown) => void) => {
      seen.push({ options });
      const req = new EventEmitter() as EventEmitter & { end: () => void };
      req.end = () => setImmediate(() => cb(Object.assign(Readable.from([]), { statusCode: 200, headers: {} })));
      return req;
    }) as unknown as typeof https.request);
    try {
      const res = await defaultTransport(new URL('https://www.python.org/'), 5000);
      expect(res.status).toBe(200);
      expect(seen[0].options.lookup).toBe(guardedLookup);
      expect(seen[0].options.method).toBe('GET');
      expect(seen[0].options.signal).toBeDefined();
    } finally {
      spy.mockRestore();
    }
  });
});
