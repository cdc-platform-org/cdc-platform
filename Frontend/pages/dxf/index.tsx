/**
 * /dxf: Photo to CNC DXF as a standalone app. middleware.ts serves this page as "/" on dxf.cdc.org.ge (and any host in
 * NEXT_PUBLIC_CNC_DXF_HOSTS); on the main site it is reachable at /dxf too. Signed-out visitors get the landing
 * (DxfLanding), signed-in ones the studio (CncDxfStudio, same as /dashboard/tools/cnc-dxf) inside the app shell.
 * Same account, pass and credit wallet as cdc.org.ge: it is the same Backend. SEO tags, favicon and manifest are this
 * app's own (public/dxf/); the canonical URL is the standalone domain.
 */
import Head from 'next/head';
import { GetStaticProps } from 'next';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { useAuth } from '../../src/context/AuthContext';
import ToolErrorBoundary from '../../src/components/common/ToolErrorBoundary';
import DigitalToolAccessGate from '../../src/components/tools/DigitalToolAccessGate';
import CncDxfStudio from '../../src/components/tools/cncDxf/CncDxfStudio';
import DxfAppShell, { DXF_BRAND } from '../../src/components/standalone/DxfAppShell';
import DxfLanding from '../../src/components/standalone/DxfLanding';
import { cncDxfCanonicalOrigin } from '../../src/utils/standaloneHosts';

export default function DxfAppPage() {
  const { t } = useTranslation('cncDxfApp');
  const { locale, defaultLocale } = useRouter();
  const { user, isAuthenticated, loading } = useAuth();
  const origin = cncDxfCanonicalOrigin();
  const url = `${origin}${locale && locale !== defaultLocale ? `/${locale}` : ''}/`;
  const title = `${DXF_BRAND} · ${t('metaTitle')}`;
  // Same gate as ProtectedRoute: accounts awaiting approval or rejected do not get the studio.
  const canUseStudio = isAuthenticated && user?.status !== 'PENDING_APPROVAL' && user?.status !== 'REJECTED';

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
        <meta key="og:image" property="og:image" content={`${origin}/dxf/og.png`} />
        <meta key="og:image:width" property="og:image:width" content="1200" />
        <meta key="og:image:height" property="og:image:height" content="630" />
        <meta key="twitter:card" name="twitter:card" content="summary_large_image" />
        <meta key="twitter:title" name="twitter:title" content={title} />
        <meta key="twitter:description" name="twitter:description" content={t('metaDescription')} />
        <meta key="twitter:image" name="twitter:image" content={`${origin}/dxf/og.png`} />
        <link key="icon" rel="icon" type="image/svg+xml" href="/dxf/favicon.svg" />
        <link key="apple-touch-icon" rel="apple-touch-icon" href="/dxf/icon-192.png" />
        <link key="manifest" rel="manifest" href="/dxf/manifest.webmanifest" />
        <meta key="apple-mobile-web-app-title" name="apple-mobile-web-app-title" content="CNC DXF" />
      </Head>
      <DxfAppShell>
        {loading ? (
          <div className="flex min-h-[50vh] items-center justify-center text-sm text-cdc-muted">…</div>
        ) : canUseStudio ? (
          <ToolErrorBoundary>
            <DigitalToolAccessGate toolKey="cnc-dxf"><CncDxfStudio /></DigitalToolAccessGate>
          </ToolErrorBoundary>
        ) : (
          <DxfLanding />
        )}
      </DxfAppShell>
    </>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'cncDxf', 'aiCredits', 'cncDxfApp'])) },
});
