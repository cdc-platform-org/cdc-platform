/**
 * "Lego Aia" - the self-check quiz of a lesson. The questions arrive WITHOUT the answer key; the server grades the attempt
 * (POST .../quiz) and sends back which answers were right with a one-line explanation. Changing an answer clears the old result.
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { LessonContent, QuizResult, submitQuiz } from '../../services/personalCourseService';
import { errorText } from './shared';

interface Props {
  lessonId: string;
  questions: LessonContent['quiz'];
  disabled: boolean;
  bestScore: number | null;
  onAttempt: () => void;
}

export default function QuizBlock({ lessonId, questions, disabled, bestScore, onAttempt }: Props) {
  const { t } = useTranslation('personalCourses');
  const [answers, setAnswers] = useState<Array<number | null>>(() => questions.map(() => null));
  const [result, setResult] = useState<QuizResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const complete = answers.every((a) => a !== null);

  async function check() {
    setBusy(true);
    setError(null);
    try {
      setResult(await submitQuiz(lessonId, answers as number[]));
      onAttempt();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="pc-quiz" className="space-y-3">
      <div>
        <h2 id="pc-quiz" className="text-base font-extrabold text-cdc-ink">{t('lesson.quiz')}</h2>
        <p className="text-xs text-cdc-muted">{t('lesson.quizHint')}</p>
      </div>
      {questions.map((q, qi) => (
        <fieldset key={qi} className="rounded-xl border border-cdc-border p-3">
          <legend className="px-1 text-sm font-bold text-cdc-ink">{qi + 1}. {q.question}</legend>
          <div className="mt-1 space-y-1.5">
            {q.options.map((option, oi) => {
              const verdict = result?.results[qi];
              const mark = verdict && oi === verdict.correctIndex ? 'font-bold text-green-700' : verdict && answers[qi] === oi && !verdict.correct ? 'text-red-600' : 'text-cdc-ink';
              return (
                <label key={oi} className={`flex cursor-pointer items-center gap-2 text-sm ${mark}`}>
                  <input
                    type="radio"
                    name={`pc-q-${qi}`}
                    checked={answers[qi] === oi}
                    disabled={disabled}
                    onChange={() => {
                      setAnswers((prev) => prev.map((a, i) => (i === qi ? oi : a)));
                      setResult(null);
                    }}
                  />
                  {option}
                </label>
              );
            })}
          </div>
          {result?.results[qi] && result.results[qi].explanation && <p className="mt-2 text-xs text-cdc-muted">{result.results[qi].explanation}</p>}
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={check} disabled={disabled || busy || !complete} className="vip-btn-primary cursor-pointer disabled:opacity-60">{t('lesson.check')}</button>
        {result && <span role="status" className="text-sm font-bold text-cdc-ink">{t('lesson.score', { score: result.score })}</span>}
        {(result?.bestScore ?? bestScore) !== null && <span className="text-xs text-cdc-muted">{t('lesson.best', { score: result?.bestScore ?? bestScore })}</span>}
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </section>
  );
}
