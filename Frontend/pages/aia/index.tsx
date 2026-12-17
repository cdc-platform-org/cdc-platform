/**
 * /aia: the standalone site of the AI teacher Aia. middleware.ts serves this page as "/" on aia.cdc.org.ge (and any host in
 * NEXT_PUBLIC_AIA_HOSTS); on the main site it is reachable at /aia too. Above the fold: the headline, the goal field and the free
 * 3-minute diagnostic; below: the five steps (diagnostic -> Lego syllabus -> mentor chat -> proctored exam -> QR certificate),
 * "every lesson is practical" and the certificate / digital passport with a check box. Signed-in visitors see the same page with
 * every step linked into the product. All other routes (sign-in, lessons, payments, /verify) are the normal CDC pages on this
 * host. SEO: the canonical URL is the Aia domain when one is configured, so the two hosts are not duplicate content.
 */
import Head from 'next/head';
import { GetStaticProps } from 'next';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { useAuth } from '../../src/context/AuthContext';
import AiaShell from '../../src/components/aia/AiaShell';
import AiaCover from '../../src/components/aia/AiaCover';
import AiaHero from '../../src/components/aia/AiaHero';
import AiaSteps from '../../src/components/aia/AiaSteps';
import AiaPractical from '../../src/components/aia/AiaPractical';
import AiaPassport from '../../src/components/aia/AiaPassport';
import { aiaCanonicalOrigin } from '../../src/utils/aiaHosts';
import { SITE_URL } from '../../src/utils/seo';

export default function AiaPage() {
  const { t } = useTranslation('aiaLanding');
  const { locale, defaultLocale } = useRouter();
  const { isAuthenticated } = useAuth();
  // Without a configured Aia domain this page is just /aia on the main site, canonical there (each language has its own URL: /en/aia ...).
  const aiaOrigin = aiaCanonicalOrigin();
  const prefix = locale && locale !== defaultLocale ? `/${locale}` : '';
  const url = aiaOrigin ? `${aiaOrigin}${prefix || '/'}` : `${SITE_URL}${prefix}/aia`;
  const title = t('meta.title');
  const ogImage = `${aiaOrigin || SITE_URL}/api/og/page/aia${locale === 'ka' || !locale ? '' : '?lang=en'}`;

  return (
    <>
      <Head>
        <title key="title">{title}</title>
        <meta key="description" name="description" content={t('meta.description')} />
        <link key="canonical" rel="canonical" href={url} />
        <meta key="og:type" property="og:type" content="website" />
        <meta key="og:site_name" property="og:site_name" content={t('brand')} />
        <meta key="og:title" property="og:title" content={title} />
        <meta key="og:description" property="og:description" content={t('meta.description')} />
        <meta key="og:url" property="og:url" content={url} />
        <meta key="og:image" property="og:image" content={ogImage} />
        <meta key="og:image:width" property="og:image:width" content="1200" />
        <meta key="og:image:height" property="og:image:height" content="630" />
        <meta key="twitter:card" name="twitter:card" content="summary_large_image" />
        <meta key="twitter:image" name="twitter:image" content={ogImage} />
        <meta key="twitter:title" name="twitter:title" content={title} />
        <meta key="twitter:description" name="twitter:description" content={t('meta.description')} />
        <link key="icon" rel="icon" type="image/png" sizes="64x64" href="/aia/favicon-64.png" />
        <link key="apple-touch-icon" rel="apple-touch-icon" sizes="180x180" href="/aia/apple-touch-icon.png" />
        <meta key="apple-mobile-web-app-title" name="apple-mobile-web-app-title" content={t('brand')} />
      </Head>
      <AiaShell codeRain>
        {/* The cover shows the admin-managed main banner (AiaBanner, Admin -> Main banner) with the tutorial button on its edge; a built-in picture covers an empty slot. */}
        <AiaCover />
        <AiaHero />
        <AiaSteps linked={isAuthenticated} />
        <AiaPractical />
        <AiaPassport />
      </AiaShell>
    </>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'aiaLanding', 'auth', 'videoTutorial'])) },
});
