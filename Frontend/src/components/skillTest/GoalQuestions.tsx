/**
 * Free diagnostic, step 2 - the AI-written questions for the visitor's goal, one at a time (radio buttons, back / next, progress bar).
 * The answers are only indexes of the shown options; the key is sealed in the session token on the server. The skip link stays visible.
 */
import { useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import type { GoalDiagnosticStart } from '../../services/skillDiagnosticService';
import SkipDiagnosticLink from './SkipDiagnosticLink';

interface Props {
  session: GoalDiagnosticStart;
  answers: Record<string, number>;
  onAnswer: (questionId: string, optionIndex: number) => void;
  onFinish: () => void;
  onSkip: () => void;
  busy: boolean;
  error: string | null;
}

export default function GoalQuestions({ session, answers, onAnswer, onFinish, onSkip, busy, error }: Props) {
  const { t } = useTranslation('skillTest');
  const [step, setStep] = useState(0);
  const total = session.questions.length;
  const question = session.questions[step];
  const picked = answers[question.id];
  const last = step === total - 1;
  const primary = 'inline-flex items-center gap-2 rounded-lg bg-cdc-primary px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60';

  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-cdc-muted">
        <span className="blog-heading-safe min-w-0 truncate">{session.goal}</span>
        <span className="shrink-0">{t('questionOf', { current: step + 1, total })}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-cdc-primary-soft" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={step + 1}>
        <div className="h-full rounded-full bg-cdc-primary transition-all" style={{ width: `${((step + 1) / total) * 100}%` }} />
      </div>
      <h2 className="blog-heading-safe mt-6 text-lg font-bold text-cdc-ink">{question.text}</h2>
      <div className="mt-4 grid gap-3" role="radiogroup" aria-label={question.text}>
        {question.options.map((option, index) => (
          <button
            key={`${question.id}-${index}`}
            type="button"
            role="radio"
            aria-checked={picked === index}
            onClick={() => onAnswer(question.id, index)}
            className={`rounded-xl border px-4 py-3 text-left text-sm transition-colors ${picked === index ? 'border-cdc-primary bg-cdc-primary-soft font-semibold text-cdc-ink' : 'border-cdc-border bg-cdc-surface text-cdc-ink hover:border-cdc-primary'}`}
          >
            {option}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-6 flex items-center justify-between">
        <button type="button" disabled={step === 0} onClick={() => setStep((s) => s - 1)} className="inline-flex items-center gap-1 text-sm font-medium text-cdc-muted hover:text-cdc-ink disabled:opacity-40">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('back')}
        </button>
        {last ? (
          <button type="button" disabled={busy || Object.keys(answers).length === 0} onClick={onFinish} className={primary}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{t('finish')}
          </button>
        ) : (
          <button type="button" disabled={picked === undefined} onClick={() => setStep((s) => s + 1)} className={primary}>
            {t('next')}<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="mt-8 border-t border-cdc-border pt-5">
        <SkipDiagnosticLink onSkip={onSkip} disabled={busy} />
      </div>
    </div>
  );
}
