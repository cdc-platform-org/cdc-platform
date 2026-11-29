/**
 * Lesson flow - the progress strip above the video: "Lesson 3 / 12", the whole-course percentage and a bar.
 * It sits in the main column right above the player, so it is the first thing on a phone as well (the curriculum sidebar is below the
 * video on small screens). Texts: namespace `courses`, keys `lessonFlow.*`.
 */
import { useTranslation } from 'next-i18next';
import { LessonFlow } from './lessonFlowMath';

export default function LessonProgressHeader({ flow }: { flow: LessonFlow }) {
  const { t } = useTranslation('courses');
  if (flow.total === 0) return null;
  return (
    <div className="mb-3 rounded-xl border border-cdc-border bg-cdc-surface px-4 py-3" data-testid="lesson-progress-header">
      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-cdc-muted">
        <span>{flow.position > 0 ? t('lessonFlow.lessonOf', { current: flow.position, total: flow.total }) : t('lessonFlow.lessonsTotal', { total: flow.total })}</span>
        <span className="text-cdc-ink">{t('lessonFlow.percentDone', { percent: flow.percent })}</span>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-cdc-primary-soft"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={flow.percent}
        aria-label={t('lessonFlow.percentDone', { percent: flow.percent })}
      >
        <div className="h-full rounded-full bg-cdc-primary transition-all duration-500" style={{ width: `${flow.percent}%` }} />
      </div>
    </div>
  );
}
