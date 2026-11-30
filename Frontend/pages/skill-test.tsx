/**
 * /skill-test - the free, public skill diagnostic (the marketing funnel's first step). No login: the flow lives in
 * src/components/skillTest/SkillTestFlow.tsx; the result screen offers the 7-day free trial of the recommended course.
 */
import { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import SiteHeader from '../src/components/layout/SiteHeader';
import SiteFooter from '../src/components/layout/SiteFooter';
import SEOHead from '../src/components/seo/SEOHead';
import SkillTestFlow from '../src/components/skillTest/SkillTestFlow';

export default function SkillTestPage() {
  const { t } = useTranslation('skillTest');
  return (
    <div className="min-h-screen bg-cdc-bg text-cdc-ink">
      <SEOHead title={t('title')} description={t('metaDescription')} canonicalPath="/skill-test" />
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-bold text-cdc-ink">{t('title')}</h1>
        <p className="mt-2 text-sm text-cdc-muted">{t('subtitle')}</p>
        <div className="mt-8">
          <SkillTestFlow />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['skillTest', 'common'])) },
});
