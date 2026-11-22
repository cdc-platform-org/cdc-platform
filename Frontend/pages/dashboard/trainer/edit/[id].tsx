// Edit a live training / workshop this trainer created. Before approval
// everything is editable; after approval only schedule, link and seats.
import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import type { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { ArrowLeft } from 'lucide-react';
import ProtectedRoute from '@/src/components/auth/ProtectedRoute';
import SiteHeader from '@/src/components/layout/SiteHeader';
import TrainerTrainingForm from '@/src/components/trainer/TrainerTrainingForm';
import { getAssignedTraining, MyAssignedLiveTraining } from '@/src/services/trainerWorkspaceService';

function EditTrainingContent({ id }: { id: string }) {
  const { t } = useTranslation('trainer');
  const router = useRouter();
  const [training, setTraining] = useState<MyAssignedLiveTraining | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    getAssignedTraining(id).then(setTraining).catch(() => setFailed(true));
  }, [id]);
  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/dashboard/trainer" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-cdc-primary-ink"><ArrowLeft className="h-4 w-4" aria-hidden />{t('back')}</Link>
      <h1 className="mt-2 mb-6 font-heading text-3xl text-cdc-ink">{t('form.editTitle')}</h1>
      {failed && <p role="alert" className="text-sm text-red-600">{t('error')}</p>}
      {!failed && !training && <p role="status" className="text-sm text-cdc-muted">{t('loading')}</p>}
      {training && <TrainerTrainingForm initial={training} onSaved={() => router.push('/dashboard/trainer?saved=1')} />}
    </main>
  );
}

export default function EditTrainerTrainingPage({ id }: { id: string }) {
  const { t } = useTranslation('trainer');
  return (
    <ProtectedRoute>
      <div className="flex min-h-screen flex-col bg-cdc-bg text-cdc-ink">
        <Head><title>{`${t('form.editTitle')} | CDC`}</title></Head>
        <SiteHeader />
        <EditTrainingContent id={id} />
      </div>
    </ProtectedRoute>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale, params }) => ({
  props: { id: String(params?.id ?? ''), ...(await serverSideTranslations(locale ?? 'ka', ['common', 'trainer'])) },
});
