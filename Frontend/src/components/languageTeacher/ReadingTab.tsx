// ============================================================
// Reading: an adapted short text (or dialogue) in the target language with a
// glossary and a context note in the learner's own language, then
// comprehension questions graded on the server. Text only — no paid speech or
// video is used here.
// ============================================================
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2 } from 'lucide-react';
import { QuestionResult, ReadingContent } from '../../services/aiaTeacherService';
import { toolPrimaryButton } from '../tools/ToolShell';
import McqQuestions from './McqQuestions';
import { SkillProps } from './types';
import { useExercise } from './useExercise';

export default function ReadingTab(props: SkillProps) {
  const { t } = useTranslation('languageTeacher');
  const { attempt, result, loading, error, start, submit } = useExercise<ReadingContent>('reading', props);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const content = attempt?.content;
  const results = (result?.feedback.results as QuestionResult[] | undefined) ?? null;

  const begin = async () => {
    setAnswers({});
    await start();
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-cdc-muted">{t('reading.intro')}</p>
      {!content && (
        <button type="button" onClick={begin} disabled={loading} className={`${toolPrimaryButton} self-start`}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {loading ? t('preparing') : t('reading.start')}
        </button>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{t(`errors.${error}`)}</p>}

      {content && (
        <>
          <h3 className="text-base font-bold text-cdc-ink">{content.title}</h3>
          <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4 text-sm">
            <p className="whitespace-pre-wrap leading-relaxed text-cdc-ink">{content.text}</p>
            {content.romanization && <p className="mt-2 whitespace-pre-wrap text-cdc-muted">{content.romanization}</p>}
          </div>

          <section aria-label={t('reading.vocabulary')}>
            <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-cdc-muted">{t('reading.vocabulary')}</h4>
            <ul className="grid gap-2 sm:grid-cols-2">
              {content.glossary.map((g, i) => (
                <li key={i} className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
                  <strong>{g.term}</strong>
                  {g.reading && <span className="text-cdc-muted"> ({g.reading})</span>} — {g.meaning}
                </li>
              ))}
            </ul>
          </section>

          <section aria-label={t('reading.context')}>
            <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-cdc-muted">{t('reading.context')}</h4>
            <p className="whitespace-pre-wrap text-sm text-cdc-ink">{content.contextNotes}</p>
          </section>

          <McqQuestions questions={content.questions} answers={answers} onAnswer={(i, key) => setAnswers((a) => ({ ...a, [String(i)]: key }))} results={results} idPrefix={attempt.attemptId} />

          {!result ? (
            <button type="button" onClick={() => submit({ answers })} disabled={loading || Object.keys(answers).length < content.questions.length} className={`${toolPrimaryButton} self-start`}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t('check')}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm font-bold text-cdc-ink">{t('score', { score: result.score })}</p>
              <button type="button" onClick={begin} disabled={loading} className={toolPrimaryButton}>
                {t('reading.another')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
