/**
 * "Lego Aia" - the practice task of a lesson: the task, its 2-3 stages (lessons written since 2026-12-08; older lessons
 * have one block and no stages) and, for a graphic-design lesson, the button that opens the Design Studio in the right
 * mode with the Aia guided tour (studio/DesignStudio/tour/designLesson.ts); for a web-programming lesson, the button that opens
 * the Code Studio (HTML/CSS/JS + live result + console) with Aia's guide and hand-in to this lesson (courses/codeStudio/codeLesson.ts).
 * Plain text from the model, never HTML.
 */
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Code2, Compass } from 'lucide-react';
import type { LessonContent } from '../../services/personalCourseService';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';
import type { StudioMode } from '../studio/DesignStudio/editorBridge';
import { rememberStudioTask, studioTourHref } from '../studio/DesignStudio/tour/designLesson';
import { codeStudioHref, rememberCodeTask } from '../courses/codeStudio/codeLesson';
import { InlineMarkdown } from './shared';

interface Props {
  practice: LessonContent['practice'];
  studioMode: StudioMode | null;
  /** Set for a web-programming lesson: the Code Studio button hands the work in to this lesson. */
  codeLessonId?: string | null;
}

/** The whole task as plain text, handed to the studio's tour card. */
function taskText(practice: LessonContent['practice']): string {
  const steps = (practice.steps ?? []).map((step, i) => `${i + 1}. ${step.title}: ${step.instructions}`);
  return [practice.title, practice.instructions, ...steps].join('\n');
}

export default function PracticeBlock({ practice, studioMode, codeLessonId }: Props) {
  const { t } = useTranslation('personalCourses');
  const steps = practice.steps ?? [];

  return (
    <section aria-labelledby="pc-practice" data-lesson-tour="practice" className={`${CARD_CLASS} p-4`}>
      <h2 id="pc-practice" className="text-base font-extrabold text-cdc-ink">{t('lesson.practice')}: {practice.title}</h2>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-cdc-ink"><InlineMarkdown text={practice.instructions} /></p>
      {steps.length > 0 && (
        <ol className="mt-3 space-y-2">
          {steps.map((step, i) => (
            <li key={i} className="flex gap-3 rounded-lg border border-cdc-border p-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cdc-primary-soft text-xs font-bold text-cdc-primary-ink" aria-hidden>{i + 1}</span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-cdc-ink">{t('lesson.stage', { n: i + 1 })}: <InlineMarkdown text={step.title} /></p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-cdc-ink"><InlineMarkdown text={step.instructions} /></p>
                {step.deliverable && <p className="mt-1 text-xs text-cdc-muted"><span className="font-bold">{t('lesson.deliverable')}:</span> <InlineMarkdown text={step.deliverable} /></p>}
              </div>
            </li>
          ))}
        </ol>
      )}
      {practice.deliverable && <p className="mt-2 text-xs text-cdc-muted"><span className="font-bold">{t('lesson.deliverable')}:</span> <InlineMarkdown text={practice.deliverable} /></p>}
      {studioMode && (
        <div className="mt-3">
          <Link
            href={studioTourHref(studioMode)}
            onClick={() => rememberStudioTask(taskText(practice))}
            data-lesson-tour="studio"
            className="vip-btn-primary inline-flex items-center gap-2 no-underline"
          >
            <Compass className="h-4 w-4" aria-hidden />
            {t('lesson.openStudio')}
          </Link>
          <p className="mt-1 text-xs text-cdc-muted">{t(studioMode === 'vector' ? 'lesson.openStudioVector' : 'lesson.openStudioPhoto')}</p>
        </div>
      )}
      {!studioMode && codeLessonId && (
        <div className="mt-3">
          <Link
            href={codeStudioHref(codeLessonId)}
            onClick={() => rememberCodeTask(taskText(practice))}
            data-lesson-tour="studio"
            className="vip-btn-primary inline-flex items-center gap-2 no-underline"
          >
            <Code2 className="h-4 w-4" aria-hidden />
            {t('lesson.openCodeStudio')}
          </Link>
          <p className="mt-1 text-xs text-cdc-muted">{t('lesson.openCodeStudioHint')}</p>
        </div>
      )}
    </section>
  );
}
