/**
 * Mastery Drill — the learner answers one closed question at a time on their weakest topic, graded by code (Backend
 * drillService.ts); right or wrong, the correct answer and a short explanation from the lesson follow, and after repeated
 * misses "explain it differently" asks Aia once (cached per question and language). States: QUESTION, PREPARING (the
 * lesson's question bank is being written: re-checked every few seconds), DONE (no weak topic left), EXHAUSTED (all
 * repeats are scheduled for later) and NO_BANK (no questions for this topic: the AI practice round of ReinforcementPanel
 * is the fallback). Opened from WeakTopicsGate.tsx; tells it when a topic changes so the gate re-reads readiness.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { CheckCircle2, Loader2, Sparkles, XCircle, Hourglass, PartyPopper } from 'lucide-react';
import { apiErrorMessage } from '../../../../../services/courseMentorService';
import { mentorErrorKey } from '../../../../../services/mentorPassService';
import { DrillAnswer, DrillResult, DrillView, answerDrill, explainDifferently, getDrill } from '../../../../../services/courseMentorDrillService';
import { MentorInline, MentorMarkdown } from '../../MentorMarkdown';
import DrillQuestionCard from './DrillQuestionCard';
import { answerLabel, emptyAnswer, isComplete, isDrillDisabled, streakProgress } from './drillLib';

const PREPARING_POLL_MS = 5000;

interface Props { courseId: string; onProgress: () => void; onDisabled: () => void }

export default function DrillPanel({ courseId, onProgress, onDisabled }: Props) {
  const { t } = useTranslation('courseMentor');
  const [view, setView] = useState<DrillView | null>(null);
  const [answer, setAnswer] = useState<DrillAnswer>({});
  const [result, setResult] = useState<DrillResult | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const [busy, setBusy] = useState<'load' | 'answer' | 'explain' | null>('load');
  const [error, setError] = useState<string | null>(null);
  const poll = useRef<ReturnType<typeof setTimeout> | null>(null);

  const errorText = useCallback((err: unknown) => {
    const key = mentorErrorKey(err);
    return key ? t(key) : apiErrorMessage(err, t('errors.generic'));
  }, [t]);

  const load = useCallback(async () => {
    if (poll.current) clearTimeout(poll.current);
    setBusy('load');
    setError(null);
    try {
      const next = await getDrill(courseId);
      setView(next);
      setAnswer(next.question ? emptyAnswer(next.question) : {});
      setResult(null);
      setOther(null);
      if (next.state === 'PREPARING') poll.current = setTimeout(load, PREPARING_POLL_MS);
    } catch (err) {
      if (isDrillDisabled(err)) onDisabled();
      else setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }, [courseId, errorText, onDisabled]);

  useEffect(() => {
    load();
    return () => { if (poll.current) clearTimeout(poll.current); };
  }, [load]);

  const question = view?.question ?? null;

  const send = async () => {
    if (!question || !isComplete(question, answer)) return;
    setBusy('answer');
    setError(null);
    try {
      setResult(await answerDrill(courseId, question.itemId, answer));
      onProgress();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const explain = async () => {
    if (!question) return;
    setBusy('explain');
    setError(null);
    try {
      setOther((await explainDifferently(courseId, question.itemId)).explanation);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (!view) {
    return busy === 'load'
      ? <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('learn.drill.loading')}</p>
      : error ? <p role="alert" className="text-sm font-semibold text-red-600">{error}</p> : null;
  }

  const topicNow = question ? view.topics.find((x) => x.topic === question.topic) : undefined;
  const progress = result ? streakProgress(result.mastery) : topicNow ? streakProgress(topicNow) : null;

  return (
    <div className="rounded-xl border border-violet-200 dark:border-violet-500/30 bg-violet-50/40 dark:bg-violet-500/5 p-3 md:p-4 space-y-3" aria-live="polite">
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}

      {view.state === 'QUESTION' && question && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-cdc-muted">
            <span className="font-bold text-cdc-ink"><MentorInline text={question.topic} /></span>
            {progress && <span>{t('learn.drill.streak', { done: progress.done, goal: progress.goal })}</span>}
          </div>
          <DrillQuestionCard question={question} answer={answer} onChange={setAnswer} disabled={!!result || busy !== null} />
          {!result && (
            <button type="button" onClick={send} disabled={busy !== null || !isComplete(question, answer)}
              className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-4 py-2 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
              {busy === 'answer' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}{t('learn.drill.check')}
            </button>
          )}
          {result && (
            <div className="space-y-2">
              <p role="status" className={`inline-flex items-center gap-2 text-sm font-bold ${result.correct ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>
                {result.correct ? <CheckCircle2 className="w-4 h-4" aria-hidden /> : <XCircle className="w-4 h-4" aria-hidden />}
                {result.correct ? t('learn.drill.right') : t('learn.drill.wrong')}
              </p>
              {!result.correct && result.correctAnswer && (
                <p className="text-sm text-cdc-ink"><span className="font-bold">{t('learn.drill.correctWas')}</span> <MentorInline text={answerLabel(question, result.correctAnswer)} /></p>
              )}
              {result.explanation && <div className="text-sm text-cdc-ink"><MentorMarkdown text={result.explanation} /></div>}
              {result.sourceExcerpt && (
                <blockquote className="border-l-4 border-violet-300 pl-3 text-xs text-cdc-muted"><span className="font-bold">{t('learn.drill.fromLesson')}</span> <MentorInline text={result.sourceExcerpt} /></blockquote>
              )}
              {result.mastery.status === 'MASTERED' && (
                <p className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-sm font-bold text-emerald-800 dark:text-emerald-200">
                  <PartyPopper className="w-4 h-4" aria-hidden />{t('learn.reinforce.masteredCheer', { topic: result.mastery.topic })}
                </p>
              )}
              {other && <div className="rounded-xl border border-cdc-border bg-cdc-surface p-3 text-sm text-cdc-ink"><MentorMarkdown text={other} /></div>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={load} disabled={busy !== null}
                  className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-4 py-2 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
                  {busy === 'load' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}{t('learn.drill.next')}
                </button>
                {result.canExplainDifferently && !other && (
                  <button type="button" onClick={explain} disabled={busy !== null}
                    className="inline-flex items-center gap-2 rounded-xl border border-cdc-border bg-cdc-surface px-4 py-2 text-sm font-bold text-cdc-ink cursor-pointer disabled:opacity-60">
                    {busy === 'explain' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}{t('learn.drill.explainOther')}
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {view.state === 'PREPARING' && (
        <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('learn.drill.preparing')}</p>
      )}
      {view.state === 'DONE' && (
        <p className="inline-flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-300"><PartyPopper className="w-4 h-4" aria-hidden />{t('learn.drill.done')}</p>
      )}
      {view.state === 'EXHAUSTED' && (
        <p className="inline-flex items-center gap-2 text-sm text-cdc-ink"><Hourglass className="w-4 h-4" aria-hidden />{t('learn.drill.exhausted')}</p>
      )}
      {(view.state === 'EXHAUSTED' || view.state === 'NO_BANK') && view.fallback && (
        <p className="text-sm text-cdc-muted">{t('learn.drill.fallback', { topic: view.fallback.topic })}</p>
      )}
      {view.bankBlocked && view.state !== 'QUESTION' && <p className="text-xs text-cdc-muted">{t('learn.drill.bankBlocked')}</p>}
    </div>
  );
}
