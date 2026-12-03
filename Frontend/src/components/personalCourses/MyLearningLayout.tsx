/**
 * Page frame of the "Lego Aia" personal-course pages (/dashboard/my-learning/...): login required, the site header and footer, a back
 * link and a centered column. The pages themselves only choose the content and load their translation namespace.
 */
import { ReactNode } from 'react';
import Head from 'next/head';
import { useTranslation } from 'next-i18next';
import ProtectedRoute from '../auth/ProtectedRoute';
import BackButton from '../common/BackButton';
import SiteFooter from '../layout/SiteFooter';
import SiteHeader from '../layout/SiteHeader';

export default function MyLearningLayout({ children, backHref = '/dashboard?tab=courses', wide = false }: { children: ReactNode; backHref?: string; wide?: boolean }) {
  const { t } = useTranslation('personalCourses');
  return (
    <ProtectedRoute>
      <div className="-mx-4 flex min-h-screen flex-col bg-cdc-bg px-4 text-cdc-ink sm:-mx-6 sm:px-6">
        <Head>
          <title>{`${t('pageTitle')} | CDC Platform`}</title>
          <meta name="robots" content="noindex" />
        </Head>
        <SiteHeader />
        <main className={`mx-auto w-full flex-1 px-4 py-6 sm:px-6 md:py-8 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>
          <div className="mb-4">
            <BackButton fallbackHref={backHref} label={t('back')} />
          </div>
          {children}
        </main>
        <SiteFooter />
      </div>
    </ProtectedRoute>
  );
}
