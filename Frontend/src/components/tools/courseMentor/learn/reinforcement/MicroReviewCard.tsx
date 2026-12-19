/**
 * Personal Mentor (student) — the micro-review of one weak topic: why the answers were wrong, the rule, an example
 * (written by Backend services/courseMentorAgent/remedialService.ts, stored as a MentorRemediation row). Shown above the
 * fresh practice questions, in the lesson (LessonSessionView.tsx) and in the reinforcement queue (ReinforcementPanel.tsx).
 * react-markdown escapes raw HTML, so model-written text never becomes markup. No images (a model-written ![](https://...) would
 * load a third-party URL when the card opens) and links open in a new tab without the opener.
 */
import { useTranslation } from 'next-i18next';
import ReactMarkdown, { type Components } from 'react-markdown';
import { Lightbulb } from 'lucide-react';
import { STATUS_TONE, Status } from './masteryLib';

const MD_COMPONENTS: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className="text-cdc-primary underline">{children}</a>,
};

export default function MicroReviewCard({ topic, status, explanation }: { topic: string; status?: Status; explanation: string }) {
  const { t } = useTranslation('courseMentor');
  return (
    <section className="rounded-xl border border-violet-200 dark:border-violet-500/30 bg-white dark:bg-cdc-surface p-4" aria-label={t('learn.reinforce.reviewTitle', { topic })}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Lightbulb className="w-4 h-4 text-violet-600 dark:text-violet-300" aria-hidden />
        <h4 className="font-extrabold text-cdc-ink text-sm">{t('learn.reinforce.reviewTitle', { topic })}</h4>
        {status && <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${STATUS_TONE[status]}`}>{t(`learn.weakStatus.${status}`)}</span>}
      </div>
      <div className="text-sm text-cdc-ink leading-relaxed space-y-2 [&_strong]:font-extrabold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5">
        <ReactMarkdown disallowedElements={['img']} components={MD_COMPONENTS}>{explanation}</ReactMarkdown>
      </div>
    </section>
  );
}
