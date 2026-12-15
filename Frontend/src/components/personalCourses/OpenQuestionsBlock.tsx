/**
 * "Lego Aia" - the open-ended questions of a lesson (since 2026-12-08; older lessons have none and this renders nothing).
 * The learner writes an answer in their own words; the server compares it with the stored sample answer and the points a good
 * answer covers (POST .../open-answer, word stems, NO AI call) and only then reveals the sample. A hint for self-study:
 * nothing is graded or stored.
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { CheckCircle2, Circle } from 'lucide-react';
import { LessonContent, OpenAnswerCheck, checkOpenAnswer } from '../../services/personalCourseService';
import { errorText, InlineMarkdown } from './shared';

interface Props {
  lessonId: string;
  questions: NonNullable<LessonContent['openQuestions']>;
  disabled: boolean;
}

const MIN_CHARS = 15;

export default function OpenQuestionsBlock({ lessonId, questions, disabled }: Props) {
  const { t } = useTranslation('personalCourses');
  if (questions.length === 0) return null;
  return (
    <section aria-labelledby="pc-open" data-lesson-tour="open" className="space-y-3">
      <div>
        <h2 id="pc-open" className="text-base font-extrabold text-cdc-ink">{t('lesson.openQuestions')}</h2>
        <p className="text-xs text-cdc-muted">{t('lesson.openHint')}</p>
      </div>
      {questions.map((q, i) => <OpenQuestion key={i} lessonId={lessonId} index={i} question={q.question} disabled={disabled} />)}
    </section>
  );
}

function OpenQuestion({ lessonId, index, question, disabled }: { lessonId: string; index: number; question: string; disabled: boolean }) {
  const { t } = useTranslation('personalCourses');
  const [answer, setAnswer] = useState('');
  const [check, setCheck] = useState<OpenAnswerCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      setCheck(await checkOpenAnswer(lessonId, index, answer));
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  const id = `pc-open-${index}`;
  return (
    <div className="rounded-xl border border-cdc-border p-3">
      <label htmlFor={id} className="block text-sm font-bold text-cdc-ink">{index + 1}. <InlineMarkdown text={question} /></label>
      <textarea
        id={id}
        value={answer}
        maxLength={2000}
        disabled={disabled}
        placeholder={t('lesson.openPlaceholder')}
        onChange={(e) => { setAnswer(e.target.value); setCheck(null); }}
        className="mt-2 min-h-[88px] w-full rounded-lg border border-cdc-border bg-transparent p-2 text-sm text-cdc-ink focus:border-cdc-primary focus:outline-none"
      />
      <button type="button" onClick={submit} disabled={disabled || busy || answer.trim().length < MIN_CHARS} className="vip-btn-secondary mt-2 cursor-pointer disabled:opacity-60">
        {t('lesson.openCheck')}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {check && (
        <div role="status" className="mt-3 space-y-2 rounded-lg bg-cdc-primary-soft p-3 text-xs text-cdc-ink">
          <p className="font-bold">{t('lesson.openCovered', { n: check.coveredCount, total: check.points.length })}</p>
          <ul className="space-y-1">
            {check.points.map((point, i) => (
              <li key={i} className="flex items-start gap-1.5">
                {point.covered ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-700" aria-hidden /> : <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cdc-muted" aria-hidden />}
                <span><InlineMarkdown text={point.text} /></span>
              </li>
            ))}
          </ul>
          <p><span className="font-bold">{t('lesson.openSample')}:</span> <InlineMarkdown text={check.sampleAnswer} /></p>
        </div>
      )}
    </div>
  );
}
