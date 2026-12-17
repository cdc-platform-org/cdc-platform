/**
 * /dxf: the All-in-One CNC & laser studio (text, drawing, portrait / logo) as a standalone app. middleware.ts serves this page as "/" on dxf.cdc.org.ge (and any host in
 * NEXT_PUBLIC_CNC_DXF_HOSTS); on the main site it is reachable at /dxf too. <ToolAccessGate> decides: signed-out
 * visitors get the landing (DxfLanding, whose buttons open sign-in / Google), a new account gets the free trial
 * started automatically and lands in the studio (CncDxfStudio, same as /dashboard/tools/cnc-dxf), and after the
 * trial ends new files are blocked while the local file history (CncHistory) stays.
 * Same account, pass and credit wallet as cdc.org.ge: it is the same Backend. SEO tags, favicon and manifest are this
 * app's own (public/dxf/); the canonical URL is the standalone domain.
 */
import Head from 'next/head';
import { GetStaticProps } from 'next';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import ToolErrorBoundary from '../../src/components/common/ToolErrorBoundary';
import ToolAccessGate from '../../src/components/tools/ToolAccessGate';
import CncHistory from '../../src/components/tools/cncDxf/CncHistory';
import { getEcosystemToolsCached } from '../../src/services/toolAccessService';
import CncDxfStudio from '../../src/components/tools/cncDxf/CncDxfStudio';
import DxfAppShell, { DXF_BRAND } from '../../src/components/standalone/DxfAppShell';
import DxfLanding from '../../src/components/standalone/DxfLanding';
import { cncDxfCanonicalOrigin } from '../../src/utils/standaloneHosts';
import { ogImagePath } from '../../src/utils/seo';

export default function DxfAppPage() {
  const { t } = useTranslation('cncDxfApp');
  const { locale, defaultLocale } = useRouter();
  // The trial length is an admin setting (/admin/ecosystem-tools); 7 until it is known.
  const [trialDays, setTrialDays] = useState(7);
  useEffect(() => {
    getEcosystemToolsCached().then((tools) => { const days = tools.find((tool) => tool.key === 'cnc-dxf')?.trialDays; if (days) setTrialDays(days); }).catch(() => undefined);
  }, []);
  const origin = cncDxfCanonicalOrigin();
  const url = `${origin}${locale && locale !== defaultLocale ? `/${locale}` : ''}/`;
  const title = `${DXF_BRAND} · ${t('metaTitle')}`;

  return (
    <>
      <Head>
        <title key="title">{title}</title>
        <meta key="description" name="description" content={t('metaDescription')} />
        <link key="canonical" rel="canonical" href={url} />
        <meta key="og:type" property="og:type" content="website" />
        <meta key="og:site_name" property="og:site_name" content={DXF_BRAND} />
        <meta key="og:title" property="og:title" content={title} />
        <meta key="og:description" property="og:description" content={t('metaDescription')} />
        <meta key="og:url" property="og:url" content={url} />
        <meta key="og:image" property="og:image" content={`${origin}${ogImagePath('/api/og/page/dxf', locale)}`} />
        <meta key="og:image:width" property="og:image:width" content="1200" />
        <meta key="og:image:height" property="og:image:height" content="630" />
        <meta key="twitter:card" name="twitter:card" content="summary_large_image" />
        <meta key="twitter:title" name="twitter:title" content={title} />
        <meta key="twitter:description" name="twitter:description" content={t('metaDescription')} />
        <meta key="twitter:image" name="twitter:image" content={`${origin}${ogImagePath('/api/og/page/dxf', locale)}`} />
        <link key="icon" rel="icon" type="image/svg+xml" href="/dxf/favicon.svg" />
        <link key="apple-touch-icon" rel="apple-touch-icon" href="/dxf/icon-192.png" />
        <link key="manifest" rel="manifest" href="/dxf/manifest.webmanifest" />
        <meta key="apple-mobile-web-app-title" name="apple-mobile-web-app-title" content="CNC DXF" />
      </Head>
      <DxfAppShell>
        <ToolErrorBoundary>
          <ToolAccessGate
            toolKey="cnc-dxf"
            landing={(start) => <DxfLanding onStart={start} trialDays={trialDays} />}
            history={<CncHistory />}
          >
            <CncDxfStudio />
          </ToolAccessGate>
        </ToolErrorBoundary>
      </DxfAppShell>
    </>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'cncDxf', 'aiCredits', 'cncDxfApp', 'toolAccess'])) },
});
