/**
 * "Lego Aia" - the self-check quiz of a lesson. The questions arrive WITHOUT the answer key; the server grades the attempt
 * (POST .../quiz) and sends back which answers were right, a note on the chosen option and the explanation, all stored with the
 * lesson (no AI call, so it keeps working after the AI credits run out). Changing an answer clears the old result.
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { CheckCircle2, XCircle } from 'lucide-react';
import { LessonContent, QuizResult, submitQuiz } from '../../services/personalCourseService';
import { errorText, InlineMarkdown } from './shared';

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
          <legend className="px-1 text-sm font-bold text-cdc-ink">{qi + 1}. <InlineMarkdown text={q.question} /></legend>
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
                  <span><InlineMarkdown text={option} /></span>
                </label>
              );
            })}
          </div>
          {result?.results[qi] && <Verdict verdict={result.results[qi]} correctText={q.options[result.results[qi].correctIndex]} />}
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={check} disabled={disabled || busy || !complete} className="vip-btn-primary cursor-pointer disabled:opacity-60">{t('lesson.check')}</button>
        {result && <span role="status" className="text-sm font-bold text-cdc-ink">{t('lesson.score', { score: result.score })}</span>}
        {(result?.bestScore ?? bestScore) !== null && <span className="text-xs text-cdc-muted">{t('lesson.best', { score: result?.bestScore ?? bestScore })}</span>}
      </div>
      {result && <p className="text-xs text-cdc-muted">{t('lesson.explanationFree')}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </section>
  );
}

// Right / wrong, the right answer, why the chosen option is right or wrong, and the full explanation:
// everything comes from the stored lesson, so checking costs no AI credits.
function Verdict({ verdict, correctText }: { verdict: QuizResult['results'][number]; correctText: string | undefined }) {
  const { t } = useTranslation('personalCourses');
  return (
    <div className={`mt-2 rounded-lg border p-2.5 text-xs ${verdict.correct ? 'border-green-300 bg-green-50 text-green-800 dark:border-green-500/40 dark:bg-green-500/10 dark:text-green-200' : 'border-red-300 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200'}`}>
      <p className="flex items-center gap-1.5 font-bold">
        {verdict.correct ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <XCircle className="h-3.5 w-3.5" aria-hidden />}
        {verdict.correct ? t('lesson.answerCorrect') : t('lesson.answerWrong')}
      </p>
      {!verdict.correct && correctText && <p className="mt-1">{t('lesson.correctAnswer')}: <strong><InlineMarkdown text={correctText} /></strong></p>}
      {verdict.chosenNote && <p className="mt-1"><InlineMarkdown text={verdict.chosenNote} /></p>}
      {verdict.explanation && <p className="mt-1 text-cdc-ink dark:text-slate-200"><InlineMarkdown text={verdict.explanation} /></p>}
    </div>
  );
}
