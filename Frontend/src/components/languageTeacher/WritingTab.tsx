// ============================================================
// Writing: a short task in the learner's own language, the answer is written
// in the target language, and Aia returns structured feedback (score, the
// corrected text, grammar notes, how to sound natural, strengths, mistakes) in
// the learner's own language. The score of record is stored server-side.
// ============================================================
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2 } from 'lucide-react';
import { WritingFeedback, WritingTask } from '../../services/aiaTeacherService';
import { toolPrimaryButton } from '../tools/ToolShell';
import { SkillProps, languageName } from './types';
import { useExercise } from './useExercise';

function FeedbackList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="text-xs font-bold uppercase tracking-wide text-cdc-muted">{title}</h4>
      <ul className="list-inside list-disc text-sm text-cdc-ink">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export default function WritingTab(props: SkillProps) {
  const { t, i18n } = useTranslation('languageTeacher');
  const { attempt, result, loading, error, start, submit } = useExercise<WritingTask>('writing', props);
  const [text, setText] = useState('');
  const task = attempt?.content;
  const feedback = result?.feedback as unknown as WritingFeedback | undefined;
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  const begin = async () => {
    setText('');
    await start();
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-cdc-muted">{t('writing.intro')}</p>
      {!task && (
        <button type="button" onClick={begin} disabled={loading} className={`${toolPrimaryButton} self-start`}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {loading ? t('preparing') : t('writing.start')}
        </button>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{t(`errors.${error}`)}</p>}

      {task && (
        <>
          <h3 className="text-base font-bold text-cdc-ink">{task.title}</h3>
          <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4 text-sm">
            <p className="font-semibold text-cdc-ink">{task.taskText}</p>
            <p className="mt-1 text-cdc-muted">{task.targetInstructions}</p>
            {task.hints.length > 0 && (
              <p className="mt-2 text-xs text-cdc-muted">
                <strong>{t('writing.hints')}:</strong> {task.hints.join(' · ')}
              </p>
            )}
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-semibold text-cdc-ink">
            {t('writing.yourAnswer', { language: languageName(props.target, i18n.language) })}
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, 2500))}
              disabled={Boolean(result)}
              rows={6}
              className="rounded-xl border border-cdc-border bg-cdc-surface px-3 py-2.5 text-sm font-normal leading-relaxed"
            />
            <span className="text-xs font-normal text-cdc-muted">{t('writing.words', { count: words, min: task.minWords })}</span>
          </label>

          {!result ? (
            <button type="button" onClick={() => submit({ text })} disabled={loading || !text.trim()} className={`${toolPrimaryButton} self-start`}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {loading ? t('checking') : t('writing.submit')}
            </button>
          ) : (
            <section className="flex flex-col gap-3 rounded-xl border border-cdc-border bg-cdc-surface p-4" aria-label={t('writing.feedback')}>
              <p className="text-sm font-bold text-cdc-ink">{t('score', { score: result.score })}</p>
              {feedback && (
                <>
                  <p className="text-sm text-cdc-ink">{feedback.summary}</p>
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wide text-cdc-muted">{t('writing.corrected')}</h4>
                    <p className="whitespace-pre-wrap text-sm text-cdc-ink">{feedback.corrected}</p>
                  </div>
                  <FeedbackList title={t('writing.grammar')} items={feedback.grammarFeedback} />
                  <FeedbackList title={t('writing.style')} items={feedback.styleFeedback} />
                  <FeedbackList title={t('writing.strengths')} items={feedback.strengths} />
                </>
              )}
              {result.mistakes.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-cdc-muted">{t('writing.mistakes')}</h4>
                  <ul className="flex flex-col gap-1 text-sm text-cdc-ink">
                    {result.mistakes.map((m, i) => (
                      <li key={i}>
                        <span className="text-red-600 line-through">{m.original}</span> → <span className="font-semibold text-emerald-700">{m.correction}</span>
                        {m.explanation && <span className="text-cdc-muted"> — {m.explanation}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <button type="button" onClick={begin} disabled={loading} className={`${toolPrimaryButton} self-start`}>
                {t('writing.another')}
              </button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
