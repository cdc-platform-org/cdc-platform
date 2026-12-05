// CDC sign-in hand-over (shared/cdc.ts) and the server-answer mapping (sources, lesson, logId, rating).
import { allowedApiBase, isConnectPage, isDeviceToken, isSafeSourceUrl, PROD_API } from '../src/shared/cdc';
import { rateAnswer, toResponse } from '../src/chat/client';
import { DEFAULT_SETTINGS } from '../src/shared/storage';

describe('connect page checks', () => {
  it('accepts only the CDC connect page', () => {
    expect(isConnectPage('https://www.cdc.org.ge/office-tutor/connect')).toBe(true);
    expect(isConnectPage('https://cdc.org.ge/office-tutor/connect/')).toBe(true);
    expect(isConnectPage('http://localhost:3000/office-tutor/connect?x=1')).toBe(true);
    expect(isConnectPage('https://www.cdc.org.ge/office-tutor/connect-evil')).toBe(false);
    expect(isConnectPage('https://cdc.org.ge.evil.com/office-tutor/connect')).toBe(false);
    expect(isConnectPage('http://www.cdc.org.ge/office-tutor/connect')).toBe(false);
  });
  it('pins the API address: production page -> production API, local site -> local API', () => {
    expect(allowedApiBase(`${PROD_API}/api`, 'https://www.cdc.org.ge')).toBe(PROD_API);
    expect(allowedApiBase(`${PROD_API}/api/`, 'https://cdc.org.ge')).toBe(PROD_API);
    expect(allowedApiBase('http://localhost:4000/api', 'http://localhost:3000')).toBe('http://localhost:4000');
    expect(allowedApiBase('http://localhost:4000/api', 'https://www.cdc.org.ge')).toBeNull();
    expect(allowedApiBase('https://evil.example/api', 'https://www.cdc.org.ge')).toBeNull();
    expect(allowedApiBase(42, 'https://www.cdc.org.ge')).toBeNull();
  });
  it('accepts only extension tokens, never a website JWT', () => {
    expect(isDeviceToken(`ot_${'a'.repeat(43)}`)).toBe(true);
    expect(isDeviceToken('eyJhbGciOiJIUzI1NiJ9.x.y')).toBe(false);
    expect(isDeviceToken('ot_<script>')).toBe(false);
  });
});

describe('server answer mapping', () => {
  const logId = '0b0e6a52-2f3c-4a7e-9a55-6d1c1f9c2b11';
  it('keeps Microsoft Learn sources, a known lesson and a uuid logId; drops the rest', () => {
    const r = toResponse({
      answer: 'Use VLOOKUP.',
      sources: [
        { title: 'Excel: VLOOKUP', url: 'https://learn.microsoft.com/office/vba/api/excel.worksheetfunction.vlookup' },
        { title: 'bad', url: 'javascript:alert(1)' },
        { title: 'other', url: 'https://evil.example/x' },
      ],
      lessonId: 'excel-01-autosum',
      logId,
    });
    expect(r).toEqual({ answer: 'Use VLOOKUP.', sources: [{ title: 'Excel: VLOOKUP', url: 'https://learn.microsoft.com/office/vba/api/excel.worksheetfunction.vlookup' }], lessonId: 'excel-01-autosum', logId });
    expect(toResponse({ answer: 'x', lessonId: 'nope', logId: 'not-a-uuid' })).toEqual({ answer: 'x' });
    expect(isSafeSourceUrl('https://learn.microsoft.com.evil.io/')).toBe(false);
  });
  it('rates through POST /api/office-tutor/rate with the token, and not without one', async () => {
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    const settings = { ...DEFAULT_SETTINGS, apiBaseUrl: PROD_API, apiToken: 'ot_x' };
    expect(await rateAnswer(logId, -1, settings, f as unknown as typeof fetch)).toBe(true);
    expect(f).toHaveBeenCalledWith(`${PROD_API}/api/office-tutor/rate`, expect.objectContaining({ method: 'POST', body: JSON.stringify({ logId, rating: -1 }) }));
    expect(await rateAnswer(logId, 1, DEFAULT_SETTINGS, f as unknown as typeof fetch)).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
