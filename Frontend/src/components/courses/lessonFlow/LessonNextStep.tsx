/**
 * Lesson flow - what happens after the video: a clear primary action, and a short summary once the lesson is done.
 *  - lesson not completed: one button "Complete and go to the next lesson" (or "Complete the lesson" on the last one);
 *  - lesson completed: a summary card (course progress, the next lesson by name) with one big "Next lesson" button, or, when every lesson of the
 *    course is done, a closing message that points to the assignments and the exam readiness in the sidebar.
 * Texts: namespace `courses`, keys `lessonFlow.*`. The page owns the state; this component only renders and calls back.
 */
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { LessonFlow } from './lessonFlowMath';

interface Props {
  flow: LessonFlow;
  lessonTitle: string;
  lessonCompleted: boolean;
  busy: boolean;
  onCompleteAndContinue: () => void;
  onNext: () => void;
}

export default function LessonNextStep({ flow, lessonTitle, lessonCompleted, busy, onCompleteAndContinue, onNext }: Props) {
  const { t } = useTranslation('courses');

  if (!lessonCompleted) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3" data-testid="lesson-complete-action">
        <button
          type="button"
          onClick={onCompleteAndContinue}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-cdc-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:opacity-90 disabled:opacity-60"
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          {flow.next ? t('lessonFlow.completeAndNext') : t('lessonFlow.completeLesson')}
        </button>
        {flow.next && (
          <button type="button" onClick={onNext} className="text-sm font-medium text-cdc-muted underline-offset-4 hover:text-cdc-ink hover:underline">
            {t('lessonFlow.skipToNext')}
          </button>
        )}
      </div>
    );
  }

  return (
    <section className="mt-4 rounded-xl border border-cdc-border bg-cdc-surface p-5" aria-live="polite" data-testid="lesson-summary">
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-500" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="text-base font-bold text-cdc-ink">{t('lessonFlow.lessonDone')}</h2>
          <p className="blog-heading-safe mt-1 text-sm text-cdc-muted">{lessonTitle}</p>
        </div>
      </div>
      <p className="mt-4 text-sm text-cdc-ink">{t('lessonFlow.courseProgress', { done: flow.completedCount, total: flow.total, percent: flow.percent })}</p>
      {flow.next ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-cdc-primary-soft px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-cdc-muted">{t('lessonFlow.upNext')}</p>
            <p className="blog-heading-safe text-sm font-semibold text-cdc-ink">{flow.next.title}</p>
          </div>
          <button type="button" onClick={onNext} className="inline-flex items-center gap-2 rounded-lg bg-cdc-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:opacity-90">
            {t('lessonFlow.nextLesson')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <p className="mt-4 rounded-lg bg-cdc-primary-soft px-4 py-3 text-sm text-cdc-ink">
          {flow.courseComplete ? t('lessonFlow.courseDone') : t('lessonFlow.lastLessonDone')}
        </p>
      )}
    </section>
  );
}
