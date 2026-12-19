/**
 * Personal Mentor (student) — "earlier attempts" of one open task (TaskCard.tsx): every answer the learner gave, oldest first,
 * with its score and feedback, so a resubmission shows what changed (before vs after). Loaded on demand from
 * Backend GET /course-mentor/learn/tasks/:id/attempts (append-only history, services/courseMentorAgent/attemptHistory.ts).
 */
import { useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { History, Loader2 } from 'lucide-react';
import { TaskAttempt, getTaskAttempts } from '../../../../../services/courseMentorMasteryService';
import { apiErrorMessage } from '../../../../../services/courseMentorService';
import { MentorMarkdown } from '../../MentorMarkdown';
import { MASTERY_BAR } from './masteryLib';

export function AttemptList({ attempts }: { attempts: TaskAttempt[] }) {
  const { t } = useTranslation('courseMentor');
  const { locale } = useRouter();
  return (
    <ol className="space-y-2">
      {attempts.map((a) => (
        <li key={a.attemptNo} className="rounded-lg border border-cdc-border bg-cdc-surface p-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="font-bold text-cdc-ink">{t('learn.reinforce.attemptN', { n: a.attemptNo })}</span>
            <span className="text-cdc-muted">{t(`learn.reinforce.kind.${a.kind}`, { defaultValue: '' })}</span>
            <span className="text-cdc-muted">{new Date(a.createdAt).toLocaleString(locale)}</span>
            <span className={`ml-auto font-extrabold ${a.score === null ? 'text-amber-700' : a.score >= MASTERY_BAR ? 'text-emerald-600' : 'text-red-600'}`}>
              {a.score === null ? t('learn.reinforce.notGraded') : `${Math.round(a.score)}/100`}
            </span>
          </div>
          {a.answer && <p className="whitespace-pre-wrap text-cdc-ink line-clamp-6">{a.answer}</p>}
          {a.feedback && <MentorMarkdown text={a.feedback} className="mt-1 text-cdc-muted" />}
        </li>
      ))}
    </ol>
  );
}

export default function TaskAttemptsToggle({ taskId }: { taskId: string }) {
  const { t } = useTranslation('courseMentor');
  const [open, setOpen] = useState(false);
  const [attempts, setAttempts] = useState<TaskAttempt[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setError(null);
    // Re-read every time it opens: a new answer may have been added since.
    try {
      setAttempts(await getTaskAttempts(taskId));
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.load')));
    }
  };

  return (
    <div>
      <button type="button" onClick={toggle} aria-expanded={open}
        className="inline-flex items-center gap-1.5 border-none bg-transparent p-0 text-xs font-bold text-cdc-primary cursor-pointer">
        <History className="w-3.5 h-3.5" aria-hidden />{open ? t('learn.reinforce.hideAttempts') : t('learn.reinforce.showAttempts')}
      </button>
      {open && (
        <div className="mt-2">
          {error ? <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>
            : attempts === null ? <Loader2 className="w-4 h-4 animate-spin text-cdc-muted" aria-label={t('loading')} />
            : attempts.length <= 1 ? <p className="text-xs text-cdc-muted">{t('learn.reinforce.noEarlierAttempts')}</p>
            : <AttemptList attempts={attempts} />}
        </div>
      )}
    </div>
  );
}
