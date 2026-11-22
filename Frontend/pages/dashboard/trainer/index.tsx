import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import type { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { CalendarPlus, CheckCircle2, Clapperboard, MonitorPlay, PencilLine, Send, Users } from 'lucide-react';
import ProtectedRoute from '@/src/components/auth/ProtectedRoute';
import SiteHeader from '@/src/components/layout/SiteHeader';
import {
  getTrainerMe,
  getMyAssignedTrainings,
  resubmitTrainerTraining,
  MyAssignedLiveTraining,
  TrainerMe,
  TrainingReviewStatus,
} from '@/src/services/trainerWorkspaceService';

// ============================================================
// Trainer Control Center — the home of the single "trainer / mentor"
// status an admin grants (Role = Mentor, see Backend admin.ts
// syncTrainerProfileWithRole):
//  - video courses -> Instructor Studio (/dashboard/instructor-studio)
//  - propose & schedule live trainings / workshops (admin approves)
//  - every training they run, with participants, guides and classroom.
// Also the "am I a trainer at all?" gate for /dashboard/trainer.
// Copy: public/locales/<lang>/trainer.json (all 9 site languages).
// ============================================================

const STATUS_STYLE: Record<TrainingReviewStatus | 'ADMIN', string> = {
  PENDING_REVIEW: 'border-amber-300/70 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300',
  NEEDS_REVISION: 'border-orange-300/70 bg-orange-50 text-orange-800 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-300',
  APPROVED: 'border-emerald-300/70 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300',
  REJECTED: 'border-red-300/70 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300',
  ADMIN: 'border-cdc-border bg-cdc-bg text-cdc-muted',
};

function TrainingCard({ training, onResubmitted }: { training: MyAssignedLiveTraining; onResubmitted: () => void }) {
  const { t, i18n } = useTranslation('trainer');
  const [busy, setBusy] = useState(false);
  const status = training.reviewStatus ?? 'ADMIN';
  const editable = !!training.reviewStatus && training.reviewStatus !== 'REJECTED';
  const resubmit = async () => {
    setBusy(true);
    try { await resubmitTrainerTraining(training.id); onResubmitted(); } finally { setBusy(false); }
  };
  return (
    <article className="rounded-card border border-cdc-border bg-cdc-surface p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-cdc-primary-ink">{t(`format.${training.format ?? 'TRAINING'}`)}</span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-cdc-muted">{training.category}</span>
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLE[status]}`}>{t(`status.${status}`)}</span>
          </div>
          <h2 className="mt-1 truncate text-base font-semibold text-cdc-ink">{training.title}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-cdc-muted">
            <Users className="h-3.5 w-3.5" aria-hidden />
            {new Date(training.scheduledAt).toLocaleString(i18n.language)} · {training.participantCount} / {training.maxCapacity} {t('participants')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <Link href={`/dashboard/trainer/edit/${training.id}`} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-cdc-border px-4 py-2 text-sm font-bold text-cdc-ink hover:bg-cdc-primary-soft">
              <PencilLine className="h-4 w-4" aria-hidden />{t('edit')}
            </Link>
          )}
          <Link href={`/dashboard/live-classroom/${training.id}`} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-cdc-border px-4 py-2 text-sm font-bold text-cdc-ink hover:bg-cdc-primary-soft">
            <MonitorPlay className="h-4 w-4" aria-hidden />{t('classroom')}
          </Link>
          <Link href={`/dashboard/trainer/${training.id}`} className="learning-primary">{t('open')}</Link>
        </div>
      </div>
      {training.reviewNote && (training.reviewStatus === 'NEEDS_REVISION' || training.reviewStatus === 'REJECTED') && (
        <div className="mt-4 rounded-xl border border-orange-300/60 bg-orange-50 px-4 py-3 text-sm text-orange-900 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-200">
          <p className="text-xs font-bold uppercase tracking-wider">{t('adminNote')}</p>
          <p className="mt-1 whitespace-pre-line">{training.reviewNote}</p>
          {training.reviewStatus === 'NEEDS_REVISION' && (
            <button type="button" onClick={resubmit} disabled={busy} className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
              <Send className="h-4 w-4" aria-hidden />{t('resubmit')}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function TrainerDashboardContent() {
  const { t } = useTranslation('trainer');
  const router = useRouter();
  const [me, setMe] = useState<TrainerMe | null>(null);
  const [trainings, setTrainings] = useState<MyAssignedLiveTraining[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    const meResponse = await getTrainerMe();
    setMe(meResponse);
    if (meResponse.isTrainer) setTrainings(await getMyAssignedTrainings());
  };

  useEffect(() => {
    let cancelled = false;
    load().catch(() => { if (!cancelled) setFailed(true); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  if (loading) return <p role="status" className="p-6 text-sm text-cdc-muted">{t('loading')}</p>;

  if (me && !me.isTrainer) {
    return (
      <div className="m-6 rounded-card border border-amber-200 bg-amber-50 p-6 dark:border-amber-800 dark:bg-amber-950/40">
        <h2 className="text-lg font-black text-amber-900 dark:text-amber-200">{t('notTrainerTitle')}</h2>
        <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">{t('notTrainerBody')}</p>
        <Link href="/dashboard" className="learning-primary mt-4">{t('back')}</Link>
      </div>
    );
  }

  if (failed) {
    return (
      <div role="alert" className="m-6 rounded-card border border-red-200 bg-red-50 p-6 dark:border-red-800 dark:bg-red-950/40">
        <p className="text-sm text-red-700 dark:text-red-300">{t('error')}</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-3 text-sm underline">{t('retry')}</button>
      </div>
    );
  }

  const justSaved = router.query.created === '1' ? t('created') : router.query.saved === '1' ? t('saved') : null;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="font-heading text-3xl text-cdc-ink">{t('title')}</h1>
      <p className="mt-1 text-sm text-cdc-muted">{t('subtitle')}</p>

      {justSaved && (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-300/60 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4" aria-hidden />{justSaved}
        </p>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {me?.canUploadCourses && (
          <Link href="/dashboard/instructor-studio" className="learning-course-card group flex flex-col gap-2 border border-cdc-border bg-cdc-surface p-5 no-underline">
            <Clapperboard className="h-6 w-6 text-cdc-primary-ink" aria-hidden />
            <span className="text-base font-extrabold text-cdc-ink">{t('coursesCardTitle')}</span>
            <span className="text-sm text-cdc-muted">{t('coursesCardBody')}</span>
            <span className="mt-auto pt-2 text-sm font-bold text-cdc-primary-ink">{t('coursesCardCta')}</span>
          </Link>
        )}
        <Link href="/dashboard/trainer/new" className="learning-course-card group flex flex-col gap-2 border border-cdc-border bg-cdc-surface p-5 no-underline">
          <CalendarPlus className="h-6 w-6 text-cdc-primary-ink" aria-hidden />
          <span className="text-base font-extrabold text-cdc-ink">{t('newTrainingTitle')}</span>
          <span className="text-sm text-cdc-muted">{t('newTrainingBody')}</span>
          <span className="mt-auto pt-2 text-sm font-bold text-cdc-primary-ink">{t('newTrainingCta')}</span>
        </Link>
      </div>

      <h2 className="mt-10 text-lg font-extrabold text-cdc-ink">{t('myTrainings')}</h2>
      <div className="mt-3 space-y-3">
        {trainings.length === 0
          ? <p className="text-sm text-cdc-muted">{t('empty')}</p>
          : trainings.map((training) => <TrainingCard key={training.id} training={training} onResubmitted={() => { void load(); }} />)}
      </div>
    </main>
  );
}

export default function TrainerDashboardPage() {
  const { t } = useTranslation('trainer');
  return (
    <ProtectedRoute>
      <div className="flex min-h-screen flex-col bg-cdc-bg text-cdc-ink">
        <Head><title>{`${t('title')} | CDC`}</title></Head>
        <SiteHeader />
        <TrainerDashboardContent />
      </div>
    </ProtectedRoute>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'trainer'])) },
});
