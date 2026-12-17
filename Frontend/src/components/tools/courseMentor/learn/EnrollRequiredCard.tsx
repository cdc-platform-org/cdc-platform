/**
 * Shown on /dashboard/tools/course-mentor/learn/:courseId instead of a bare red error when the server answers NOT_ENROLLED.
 * An AI-led course the learner has no access to (no enrollment, learning pass or trial) -> "enroll first" + a button to that
 * course's page; a mentor course the learner never joined -> a button back to "my courses". Logic in enrollRequiredLib.ts.
 */
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { ArrowRight, Lock } from 'lucide-react';
import { enrollHref } from './enrollRequiredLib';

export default function EnrollRequiredCard({ catalogCourseId, className = '' }: { catalogCourseId: string | null; className?: string }) {
  const { t } = useTranslation('courseMentor');
  const toCourse = catalogCourseId !== null;
  return (
    <section role="alert" data-testid="mentor-enroll-card" className={`mx-auto w-full max-w-xl rounded-2xl border border-cdc-border bg-cdc-surface p-6 text-center shadow-sm ${className}`}>
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-cdc-primary-soft text-cdc-primary-ink">
        <Lock className="h-6 w-6" aria-hidden />
      </div>
      <h2 className="text-lg font-extrabold text-cdc-ink">{toCourse ? t('learn.enroll.title') : t('learn.enroll.notJoinedTitle')}</h2>
      <p className="mt-2 text-sm text-cdc-muted">{toCourse ? t('learn.enroll.body') : t('learn.enroll.notJoinedBody')}</p>
      <Link href={enrollHref(catalogCourseId)} data-testid="mentor-enroll-cta"
        className="mt-5 inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white no-underline">
        {toCourse ? t('learn.enroll.cta') : t('learn.enroll.myCourses')}
        <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </section>
  );
}
