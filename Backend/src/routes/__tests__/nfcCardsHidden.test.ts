/**
 * The NFC business card page /c/<secretToken> must stay UNLISTED. This pins the places where it could leak:
 * robots.txt, the sitemap, response headers, the page's own meta, site navigation / footer links, and the self-hosted analytics
 * (a page view would store the secret token). Reads the Frontend files as text (same approach as cdcIntroCopy.test.ts),
 * so no frontend build is needed.
 */
import fs from 'fs';
import path from 'path';
import { recordTrackBatch } from '../../services/analytics/ingest';

const frontend = path.resolve(__dirname, '../../../../Frontend');
const read = (relative: string) => fs.readFileSync(path.join(frontend, relative), 'utf8');

describe('NFC card page stays unlisted', () => {
  it('is disallowed in robots.txt for every locale prefix', () => {
    const robots = read('public/robots.txt');
    expect(robots).toMatch(/^Disallow: \/c\/\s*$/m);
    expect(robots).toMatch(/^Disallow: \/\*\/c\/\s*$/m);
  });

  it('is not in the hand-curated sitemap', () => {
    const sitemap = read('pages/sitemap.xml.ts');
    expect(sitemap).not.toMatch(/['"`]\/c(\/|['"`])/);
    expect(sitemap).not.toMatch(/nfc/i);
  });

  it('gets noindex + no-referrer headers from the Next config', () => {
    const config = read('next.config.mjs');
    expect(config).toContain("source: '/c/:path*'");
    expect(config).toContain("{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive, nosnippet' }");
    expect(config).toContain("{ key: 'Referrer-Policy', value: 'no-referrer' }");
  });

  it('sets noindex in its own meta tag and response header, and never hands the URL on as a Referer', () => {
    const page = read('pages/c/[secretToken].tsx');
    expect(page).toContain("const ROBOTS = 'noindex, nofollow, noarchive, nosnippet'");
    expect(page).toContain('<meta name="robots" content={ROBOTS} />');
    expect(page).toContain("res.setHeader('X-Robots-Tag', ROBOTS)");
    expect(page).toContain('<meta name="referrer" content="no-referrer" />');
    const view = read('src/components/nfcCard/NfcCardView.tsx');
    expect(view).toContain("rel: 'noopener noreferrer'");
  });

  it('is rendered without the site chrome and the page-view tracker', () => {
    const app = read('pages/_app.tsx');
    // from the early return of the bare route up to the first line of the normal (full-chrome) tree
    const bare = app.slice(app.indexOf('if (isBareRoute)'), app.indexOf('No viewport meta existed'));
    expect(bare).toContain('<Component {...pageProps} />');
    expect(bare).not.toMatch(/SiteTracker|CookieConsentBanner|MobileTabBar|FloatingButtons|AuthModal/);
  });

  it('is linked from no navigation, header or footer', () => {
    const files = ['src/data/siteNavigation.ts', ...fs.readdirSync(path.join(frontend, 'src/components/layout')).filter((f) => /\.tsx?$/.test(f)).map((f) => `src/components/layout/${f}`)];
    for (const file of files) {
      expect(read(file)).not.toMatch(/['"`]\/(?:[a-z]{2}\/)?c\/|nfc-cards?/i);
    }
  });

  it('is never recorded in the analytics table (the URL itself is the secret)', async () => {
    const batch = {
      consent: true,
      events: [
        { type: 'page_view' as const, path: '/c/ia-abcd2345' },
        { type: 'page_view' as const, path: '/en/c/ia-abcd2345' },
        { type: 'click' as const, path: '/c/ia-abcd2345?x=1', target: 'Facebook' },
      ],
    };
    const kept = await recordTrackBatch(batch, { ip: '203.0.113.9', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1' });
    expect(kept).toBe(0);
  });
});
