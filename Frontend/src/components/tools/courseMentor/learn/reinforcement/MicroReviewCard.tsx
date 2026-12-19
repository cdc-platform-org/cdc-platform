/**
 * Personal Mentor (student) — the micro-review of one weak topic: why the answers were wrong, the rule, an example
 * (written by Backend services/courseMentorAgent/remedialService.ts, stored as a MentorRemediation row). Shown above the
 * fresh practice questions, in the lesson (LessonSessionView.tsx) and in the reinforcement queue (ReinforcementPanel.tsx).
 * Rendered by the shared MentorMarkdown (no raw HTML, no images), like every other model-written mentor text.
 */
import { useTranslation } from 'next-i18next';
import { Lightbulb } from 'lucide-react';
import { MentorMarkdown } from '../../MentorMarkdown';
import { STATUS_TONE, Status } from './masteryLib';

export default function MicroReviewCard({ topic, status, explanation }: { topic: string; status?: Status; explanation: string }) {
  const { t } = useTranslation('courseMentor');
  return (
    <section className="rounded-xl border border-violet-200 dark:border-violet-500/30 bg-white dark:bg-cdc-surface p-4" aria-label={t('learn.reinforce.reviewTitle', { topic })}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Lightbulb className="w-4 h-4 text-violet-600 dark:text-violet-300" aria-hidden />
        <h4 className="font-extrabold text-cdc-ink text-sm">{t('learn.reinforce.reviewTitle', { topic })}</h4>
        {status && <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_TONE[status]}`}>{t(`learn.weakStatus.${status}`)}</span>}
      </div>
      <MentorMarkdown text={explanation} className="text-sm text-cdc-ink" />
    </section>
  );
}
