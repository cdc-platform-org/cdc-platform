import type { Request } from 'express';
import { resultRedirects } from '../shared';

const withOrigin = (origin?: string) => ({ get: (name: string) => (name.toLowerCase() === 'origin' ? origin : undefined) }) as unknown as Request;

describe('BOG result redirects', () => {
  it('returns a checkout started on dxf.cdc.org.ge to that domain', () => {
    const r = resultRedirects('pay1', withOrigin('https://dxf.cdc.org.ge'));
    expect(r.successRedirectUrl).toBe('https://dxf.cdc.org.ge/payments/bog/result?paymentId=pay1');
    expect(r.failRedirectUrl).toBe('https://dxf.cdc.org.ge/payments/bog/result?paymentId=pay1&status=fail');
  });

  it('keeps the main site for its own checkouts, unknown origins and calls without a request', () => {
    for (const req of [withOrigin('https://www.cdc.org.ge'), withOrigin('https://evil.com'), withOrigin(undefined), undefined]) {
      expect(resultRedirects('pay2', req).successRedirectUrl).not.toContain('dxf.cdc.org.ge');
      expect(resultRedirects('pay2', req).successRedirectUrl).not.toContain('evil.com');
    }
  });
});
