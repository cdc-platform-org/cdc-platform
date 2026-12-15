/**
 * Shown instead of the player for a locked lesson (lesson 3+ of a course the learner has not enrolled in / has no pass or trial for).
 * The server already sent nothing of the lesson; this is only the way forward: the course page, where enrolling / paying happens.
 */
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Lock } from 'lucide-react';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';

export default function FreeLessonGate({ courseId }: { courseId: string | null }) {
  const { t } = useTranslation('courses');
  return (
    <div className={`${CARD_CLASS} flex flex-col items-center gap-2 p-8 text-center`} role="status">
      <Lock className="h-8 w-8 text-cdc-primary-ink" aria-hidden />
      <p className="text-lg font-extrabold text-cdc-ink">{t('freeLessons.lockedTitle')}</p>
      <p className="max-w-md text-sm text-cdc-muted">{t('freeLessons.lockedBody')}</p>
      <Link href={courseId ? `/courses/${courseId}` : '/courses'} className="vip-btn-primary mt-2 no-underline">{t('freeLessons.cta')}</Link>
    </div>
  );
}
