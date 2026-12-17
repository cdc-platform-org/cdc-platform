/**
 * /skill-test - the free, public skill diagnostic (the marketing funnel's first step), now built around the visitor's own goal. No login:
 * the flow lives in src/components/skillTest/SkillTestFlow.tsx. The page sits in the Aia frame (AiaShell) so a visitor coming from the Aia
 * landing never jumps to the CDC header and footer in the middle of the flow (the frame is defined in src/components/aia/AiaShell.tsx).
 */
import { GetStaticProps } from 'next';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import AiaShell from '../src/components/aia/AiaShell';
import SEOHead from '../src/components/seo/SEOHead';
import { ogImagePath } from '../src/utils/seo';
import SkillTestFlow from '../src/components/skillTest/SkillTestFlow';

export default function SkillTestPage() {
  const { t } = useTranslation('skillTest');
  const router = useRouter();
  return (
    <AiaShell>
      <SEOHead title={t('title')} description={t('metaDescription')} canonicalPath="/skill-test" ogImage={ogImagePath('/api/og/page/diagnostics', router.locale)} ogImageWidth={1200} ogImageHeight={630} />
      <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-bold text-cdc-ink">{t('title')}</h1>
        <p className="mt-2 text-sm text-cdc-muted">{t('subtitle')}</p>
        <div className="mt-8">
          <SkillTestFlow />
        </div>
      </div>
    </AiaShell>
  );
}

// aiaLanding: the Aia frame's own texts (menu, footer); auth: the sign-in / registration modal opened from the result screen.
export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['skillTest', 'common', 'aiaLanding', 'auth'])) },
});
