// ============================================================
// Multiple-choice questions shared by the Listening and Reading tabs. Answers
// are only collected here; grading happens on the server (the answer key never
// reaches the browser) and comes back as `results`.
// ============================================================
import { useTranslation } from 'next-i18next';
import { Mcq, QuestionResult } from '../../services/aiaTeacherService';

interface McqQuestionsProps {
  questions: Mcq[];
  answers: Record<string, string>;
  onAnswer: (index: number, key: string) => void;
  results: QuestionResult[] | null;
  /** Name prefix so the radio groups of two exercises never collide. */
  idPrefix: string;
}

export default function McqQuestions({ questions, answers, onAnswer, results, idPrefix }: McqQuestionsProps) {
  const { t } = useTranslation('languageTeacher');
  return (
    <ol className="flex flex-col gap-4">
      {questions.map((q, i) => {
        const graded = results?.find((r) => r.index === i);
        return (
          <li key={i} className="rounded-xl border border-cdc-border bg-cdc-surface p-4">
            <p className="mb-2 text-sm font-semibold text-cdc-ink">
              {i + 1}. {q.question}
            </p>
            <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={q.question}>
              {(Object.keys(q.options) as Array<keyof Mcq['options']>).map((key) => {
                const selected = answers[String(i)] === key;
                const isRight = graded?.correctAnswer === key;
                return (
                  <label
                    key={key}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${
                      graded && isRight ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10' : selected ? 'border-purple-400 bg-purple-50 dark:bg-purple-500/10' : 'border-cdc-border'
                    } ${graded ? 'pointer-events-none' : ''}`}
                  >
                    <input type="radio" name={`${idPrefix}-q${i}`} checked={selected} onChange={() => onAnswer(i, key)} disabled={Boolean(graded)} />
                    <span>
                      <strong>{key}.</strong> {q.options[key]}
                    </span>
                  </label>
                );
              })}
            </div>
            {graded && (
              <p className={`mt-2 text-xs font-semibold ${graded.correct ? 'text-emerald-600' : 'text-red-600'}`}>
                {graded.correct ? t('correct') : t('incorrect')} — {graded.explanation}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
