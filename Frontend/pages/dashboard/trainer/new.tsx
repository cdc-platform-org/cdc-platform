// New live training / workshop proposed by a trainer — goes to admin
// review before it appears on the site. Form: TrainerTrainingForm.
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import type { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { ArrowLeft } from 'lucide-react';
import ProtectedRoute from '@/src/components/auth/ProtectedRoute';
import SiteHeader from '@/src/components/layout/SiteHeader';
import TrainerTrainingForm from '@/src/components/trainer/TrainerTrainingForm';

function NewTrainingContent() {
  const { t } = useTranslation('trainer');
  const router = useRouter();
  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/dashboard/trainer" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-cdc-primary-ink"><ArrowLeft className="h-4 w-4" aria-hidden />{t('back')}</Link>
      <h1 className="mt-2 font-heading text-3xl text-cdc-ink">{t('form.createTitle')}</h1>
      <p className="mt-1 mb-6 text-sm text-cdc-muted">{t('form.createIntro')}</p>
      <TrainerTrainingForm onSaved={() => router.push('/dashboard/trainer?created=1')} />
    </main>
  );
}

export default function NewTrainerTrainingPage() {
  const { t } = useTranslation('trainer');
  return (
    <ProtectedRoute>
      <div className="flex min-h-screen flex-col bg-cdc-bg text-cdc-ink">
        <Head><title>{`${t('form.createTitle')} | CDC`}</title></Head>
        <SiteHeader />
        <NewTrainingContent />
      </div>
    </ProtectedRoute>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'trainer'])) },
});
