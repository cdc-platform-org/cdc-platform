// sitemap.xml of the Aia domain (middleware.ts serves it as /sitemap.xml on an Aia host): the landing page in the
// nine site languages, with hreflang alternates. Every other URL on this host is canonical on the main CDC site.
import { GetServerSideProps } from 'next';
import { aiaCanonicalOrigin } from '../../src/utils/aiaHosts';
import { DEFAULT_LOCALE, SITE_LOCALES } from '../../src/utils/seo';

const urlFor = (origin: string, locale: string) => (locale === DEFAULT_LOCALE ? `${origin}/` : `${origin}/${locale}`);

export const getServerSideProps: GetServerSideProps = async ({ res }) => {
  const origin = aiaCanonicalOrigin() ?? 'https://aia.cdc.org.ge';
  const alternates = [
    ...SITE_LOCALES.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${urlFor(origin, l)}" />`),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${urlFor(origin, DEFAULT_LOCALE)}" />`,
  ].join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${SITE_LOCALES.map((l) => `  <url>
    <loc>${urlFor(origin, l)}</loc>
${alternates}
    <changefreq>weekly</changefreq>
    <priority>${l === DEFAULT_LOCALE ? '1.0' : '0.8'}</priority>
  </url>`).join('\n')}
</urlset>`;
  res.setHeader('Content-Type', 'application/xml');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.write(xml);
  res.end();
  return { props: {} };
};

// Body never renders: getServerSideProps ends the response directly above.
export default function AiaSitemap() {
  return null;
}
