/**
 * Free 7-day trial banner (funnel): "Free trial - 5 days left" while it runs, and a calm "Your free trial has ended, your progress is saved"
 * with one way forward once it is over. It renders nothing for anyone without a trial and, with `courseId`, only for the trial's own course.
 * Texts: namespace `courses`, keys `trialBanner.*`. The trial itself lives in the Backend (routes/learningTrial.ts); this only displays it.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { useAuth } from '../../context/AuthContext';
import { LearningTrialStatus, getLearningTrialStatus } from '../../services/skillDiagnosticService';
import LearningPassOffer from './LearningPassOffer';

export default function TrialBanner({ courseId, withOffer = true }: { courseId?: string | null; withOffer?: boolean }) {
  const { t } = useTranslation('courses');
  const { user } = useAuth();
  const [status, setStatus] = useState<LearningTrialStatus | null>(null);

  useEffect(() => {
    if (!user) return;
    getLearningTrialStatus().then(setStatus).catch(() => setStatus(null));
  }, [user]);

  if (!status || status.state === 'NONE') return null;
  if (courseId && status.courseId && status.courseId !== courseId) return null;

  const active = status.state === 'ACTIVE';
  const target = status.courseId ? `/courses/${status.courseId}` : '/courses';
  return (
    <>
    <div
      className={`mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${active ? 'border-cdc-border bg-cdc-primary-soft text-cdc-ink' : 'border-amber-300 bg-amber-50 text-amber-900'}`}
      role="status"
      data-testid="trial-banner"
    >
      <span className="inline-flex items-center gap-2 font-medium">
        <Clock className="h-4 w-4" aria-hidden="true" />
        {active ? (status.daysLeft <= 1 ? t('trialBanner.lastDay') : t('trialBanner.active', { days: status.daysLeft })) : t('trialBanner.expired')}
      </span>
      {!active && (
        <Link href={target} className="rounded-lg bg-cdc-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90">
          {t('trialBanner.cta')}
        </Link>
      )}
    </div>
    {!active && withOffer && (
      <div className="mb-4">
        <LearningPassOffer courseId={status.courseId} stacked />
      </div>
    )}
    </>
  );
}
