// The pure rules of the RAG hygiene queue (hygieneRules.ts): which link failure is broken, which year is "old", which titles are
// duplicates. No database, no network.
import { classifyLinkFailure, isSimilarTitle, newestYearIn, normalizeTitle, titleSimilarity } from '../hygieneRules';

describe('classifyLinkFailure', () => {
  it.each([
    [404, 'HTTP_ERROR: HTTP 404', 'definitive', 'ბმული გატეხილია (404)'],
    [410, 'HTTP_ERROR: HTTP 410', 'definitive', 'ბმული გატეხილია (410)'],
    [null, 'TOO_MANY_REDIRECTS: Too many redirects.', 'definitive', 'გადამისამართების ჩიხი (ზედმეტად ბევრი redirect)'],
    [null, 'NOT_ALLOWED: The host x is not on the list', 'definitive', 'გადამისამართების ჩიხი: ბმული დაუშვებელ მისამართზე მიდის'],
    [null, 'PRIVATE_ADDRESS: not public', 'definitive', 'გადამისამართების ჩიხი: ბმული დაუშვებელ მისამართზე მიდის'],
    [503, 'HTTP_ERROR: HTTP 503', 'transient', 'სერვერის შეცდომა (503)'],
    [null, 'TIMEOUT: The page did not answer in time.', 'transient', 'საიტი დროულად არ პასუხობს (timeout)'],
    [null, 'NETWORK: getaddrinfo ENOTFOUND', 'transient', 'საიტთან კავშირი ვერ დამყარდა'],
    [400, 'HTTP_ERROR: HTTP 400', 'transient', 'ბმული შეცდომას აბრუნებს (400)'],
  ] as const)('%s %s -> %s', (status, reason, severity, text) => {
    expect(classifyLinkFailure(status, reason)).toEqual({ severity, reason: text });
  });

  it('a page that blocks robots, rate-limits or is not text is alive, not broken', () => {
    for (const [status, reason] of [[403, 'LOGIN_WALL: HTTP 403'], [401, 'LOGIN_WALL: HTTP 401'], [429, 'HTTP_ERROR: HTTP 429'], [200, 'TOO_LARGE: big'], [200, 'BAD_CONTENT_TYPE: pdf']] as const) {
      expect(classifyLinkFailure(status, reason).severity).toBe('none');
    }
  });
});

describe('newestYearIn', () => {
  it('finds the newest plausible year, ignoring longer numbers, future years and pre-2005 numbers', () => {
    expect(newestYearIn('2019 წლის მონაცემებით; ვერსია 2021-დან', 2026)).toBe(2021);
    expect(newestYearIn('ფასი 12021 ₾, ტელ. 2023456', 2026)).toBeNull();
    expect(newestYearIn('გეგმა 2030 წლამდე, 1999 წელს დაარსდა', 2026)).toBeNull();
    expect(newestYearIn('2000 ₾ ბიუჯეტი', 2026)).toBeNull();
    expect(newestYearIn('no years here', 2026)).toBeNull();
  });
});

describe('titles', () => {
  it('normalises case, punctuation and any script', () => {
    expect(normalizeTitle('  Photoshop-ის   საფუძვლები — დამწყებთათვის! ')).toBe('photoshop ის საფუძვლები დამწყებთათვის');
  });

  it('the same title after normalising, or most words in common, is similar; a shared word or two is not', () => {
    expect(isSimilarTitle('React Hooks: სრული გზამკვლევი', 'react hooks — სრული გზამკვლევი')).toBe(true);
    expect(isSimilarTitle('Figma ინსტალაცია Windows Mac Linux', 'Figma ინსტალაცია Windows Mac Linux 2026')).toBe(true);
    expect(isSimilarTitle('Python-ის საფუძვლები', 'Photoshop-ის საფუძვლები')).toBe(false);
    expect(isSimilarTitle('AI', 'AI')).toBe(false); // too short to call a duplicate
    expect(titleSimilarity('a b c', 'x y z')).toBe(0);
  });
});
