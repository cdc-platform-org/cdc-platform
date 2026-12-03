/**
 * /learning-passes - the pricing section for the two learning passes: 7 days for one course (the page first asks which one) and 30 days for all
 * courses. The same offer card pair is used on the lesson page, the trial banner and the course pages (src/components/learning/LearningPassOffer.tsx).
 */
import { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import SiteHeader from '../src/components/layout/SiteHeader';
import SiteFooter from '../src/components/layout/SiteFooter';
import SEOHead from '../src/components/seo/SEOHead';
import LearningPassOffer from '../src/components/learning/LearningPassOffer';

export default function LearningPassesPage() {
  const { t } = useTranslation('learningPass');
  return (
    <div className="min-h-screen bg-cdc-bg text-cdc-ink">
      <SEOHead title={t('title')} description={t('metaDescription')} canonicalPath="/learning-passes" />
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-bold text-cdc-ink">{t('title')}</h1>
        <p className="mt-2 text-sm text-cdc-muted">{t('subtitle')}</p>
        <div className="mt-8">
          <LearningPassOffer pickCourse returnPath="/learning-passes" />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['learningPass', 'common'])) },
});
