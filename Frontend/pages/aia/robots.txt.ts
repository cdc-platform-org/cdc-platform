// robots.txt of the Aia domain (middleware.ts serves it as /robots.txt on an Aia host). Only the Aia landing is for
// search engines: everything else on this host (account pages, payments, API) is the same app as cdc.org.ge and is
// either private or canonical there, so crawlers are kept to "/" and the public certificate check /verify/.
import { GetServerSideProps } from 'next';
import { aiaCanonicalOrigin } from '../../src/utils/aiaHosts';

export const getServerSideProps: GetServerSideProps = async ({ res }) => {
  const origin = aiaCanonicalOrigin() ?? 'https://aia.cdc.org.ge';
  const body = [
    'User-agent: *',
    'Allow: /$',
    'Allow: /en$',
    'Allow: /de$',
    'Allow: /es$',
    'Allow: /fr$',
    'Allow: /uk$',
    'Allow: /tr$',
    'Allow: /hy$',
    'Allow: /az$',
    'Allow: /verify/',
    // Scripts, styles and the Aia images must stay fetchable or the landing cannot be rendered by crawlers.
    'Allow: /_next/',
    'Allow: /aia/',
    'Allow: /images/',
    'Disallow: /',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.write(body);
  res.end();
  return { props: {} };
};

// Body never renders: getServerSideProps ends the response directly above.
export default function AiaRobots() {
  return null;
}
