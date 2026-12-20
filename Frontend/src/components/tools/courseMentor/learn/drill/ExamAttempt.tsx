/**
 * Group final exam — one running attempt and its result card. ExamAttempt is rendered inside FocusGuardShell (exam page
 * learn/[courseId]/exam.tsx), so it mounts only after the rules were accepted, which is when the server starts the timer.
 * All questions on one page (DrillQuestionCard), the countdown runs from the server's remainingMs (client elapsed time
 * only), answers are kept in sessionStorage per attempt so a reload loses nothing, and the sheet is sent automatically at
 * 00:00 (the server accepts it within its grace). Grading is server-side by code (Backend finalExamService.ts).
 * Exports: default ExamAttempt, ExamResultCard, ExamOutcome.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { CheckCircle2, Clock, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { apiErrorMessage } from '../../../../../services/courseMentorService';
import { DrillAnswer, ExamAttemptView, getExamAttempt, submitFinalExam } from '../../../../../services/courseMentorDrillService';
import { MentorInline } from '../../MentorMarkdown';
import DrillQuestionCard from './DrillQuestionCard';
import { emptyAnswer, examSheet, formatClock, isComplete } from './drillLib';

export interface ExamOutcome {
  scorePct: number;
  passed: boolean;
  correct: number;
  total: number;
  passPct: number;
  flagged: number;
  expired?: boolean;
  topics?: { topic: string; correct: number; total: number }[];
}

const storeKey = (attemptId: string) => `cdc:final-exam:${attemptId}`;
function readStored(attemptId: string): Record<string, DrillAnswer> {
  try {
    return JSON.parse(sessionStorage.getItem(storeKey(attemptId)) ?? '{}') as Record<string, DrillAnswer>;
  } catch {
    return {};
  }
}

const errorCode = (err: unknown) => (err as { response?: { data?: { code?: string } } })?.response?.data?.code;

export default function ExamAttempt({ attemptId, onFinished }: { attemptId: string; onFinished: (outcome: ExamOutcome) => void }) {
  const { t } = useTranslation('courseMentor');
  const [attempt, setAttempt] = useState<ExamAttemptView | null>(null);
  const [arrivedAt, setArrivedAt] = useState(0);
  const [answers, setAnswers] = useState<Record<string, DrillAnswer>>({});
  const [now, setNow] = useState(() => Date.now());
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sent = useRef(false);

  const finishFrom = useCallback((view: ExamAttemptView) => {
    if (!view.result) return false;
    onFinished({ ...view.result, total: view.total, expired: view.status === 'EXPIRED' });
    return true;
  }, [onFinished]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const view = await getExamAttempt(attemptId);
      if (finishFrom(view)) return;
      const stored = readStored(attemptId);
      setAnswers(Object.fromEntries(view.questions.map((q) => [q.itemId, stored[q.itemId] ?? emptyAnswer(q)])));
      setAttempt(view);
      setArrivedAt(Date.now());
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.load')));
    }
  }, [attemptId, finishFrom, t]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const change = (itemId: string, answer: DrillAnswer) => {
    setConfirming(false);
    setAnswers((prev) => {
      const next = { ...prev, [itemId]: answer };
      try { sessionStorage.setItem(storeKey(attemptId), JSON.stringify(next)); } catch { /* private mode: answers live in memory only */ }
      return next;
    });
  };

  const submit = useCallback(async () => {
    if (!attempt || sent.current) return;
    sent.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitFinalExam(attemptId, examSheet(attempt.questions, answers));
      try { sessionStorage.removeItem(storeKey(attemptId)); } catch { /* ignore */ }
      onFinished(res);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'EXAM_EXPIRED' || code === 'EXAM_FINISHED') {
        // Already closed on the server (time ran out, or another tab sent it): show what the server recorded.
        const view = await getExamAttempt(attemptId).catch(() => null);
        if (view && finishFrom(view)) return;
      }
      sent.current = false;
      setError(apiErrorMessage(err, t('errors.generic')));
    } finally {
      setSubmitting(false);
    }
  }, [attempt, attemptId, answers, onFinished, finishFrom, t]);

  const left = attempt ? Math.max(0, (attempt.remainingMs ?? 0) - (now - arrivedAt)) : 0;
  useEffect(() => {
    if (attempt && left <= 0 && !sent.current) submit();
  }, [attempt, left, submit]);

  if (!attempt) {
    return error ? (
      <div role="alert" className="text-sm">
        <p className="font-semibold text-red-600">{error}</p>
        <button type="button" onClick={load} className="mt-2 rounded-lg border border-cdc-border bg-cdc-surface px-3 py-1.5 text-sm font-bold text-cdc-ink cursor-pointer">{t('learn.exam.retry')}</button>
      </div>
    ) : <Loader2 className="w-6 h-6 animate-spin text-cdc-muted" aria-label={t('loading')} />;
  }

  const done = attempt.questions.filter((q) => isComplete(q, answers[q.itemId])).length;
  const missing = attempt.questions.length - done;
  const lowTime = left < 60_000;

  return (
    <div className="space-y-4">
      <div className="sticky top-2 z-30 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cdc-border bg-cdc-surface/95 px-4 py-2 shadow-sm backdrop-blur">
        <span className={`inline-flex items-center gap-2 text-sm font-extrabold tabular-nums ${lowTime ? 'text-red-600' : 'text-cdc-ink'}`} role="timer" aria-live="off">
          <Clock className="w-4 h-4" aria-hidden />{t('learn.exam.timeLeft', { time: formatClock(left) })}
        </span>
        <span className="text-sm text-cdc-muted">{t('learn.exam.answered', { done, total: attempt.questions.length })}</span>
      </div>

      <ol className="space-y-4 pl-0 list-none">
        {attempt.questions.map((q, i) => (
          <li key={q.itemId} className="rounded-2xl border border-cdc-border bg-cdc-surface p-4">
            <DrillQuestionCard question={q} answer={answers[q.itemId] ?? emptyAnswer(q)} onChange={(a) => change(q.itemId, a)} disabled={submitting}
              label={t('learn.exam.question', { n: i + 1, total: attempt.questions.length })} />
          </li>
        ))}
      </ol>

      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {confirming && missing > 0 && <p role="status" className="text-sm font-semibold text-amber-700 dark:text-amber-300">{t('learn.exam.unanswered', { n: missing })}</p>}
      <button type="button" disabled={submitting}
        onClick={() => (missing > 0 && !confirming ? setConfirming(true) : submit())}
        className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
        {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
        {confirming && missing > 0 ? t('learn.exam.submitAnyway') : t('learn.exam.submit')}
      </button>
    </div>
  );
}

export function ExamResultCard({ outcome }: { outcome: ExamOutcome }) {
  const { t } = useTranslation('courseMentor');
  return (
    <div className={`rounded-2xl border p-4 md:p-5 space-y-3 ${outcome.passed ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/30 dark:bg-emerald-500/5' : 'border-amber-200 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/5'}`}>
      <p className="inline-flex items-center gap-2 text-lg font-extrabold text-cdc-ink">
        {outcome.passed ? <CheckCircle2 className="w-6 h-6 text-emerald-600" aria-hidden /> : <XCircle className="w-6 h-6 text-amber-600" aria-hidden />}
        {outcome.passed ? t('learn.exam.resultPassed', { score: outcome.scorePct }) : t('learn.exam.resultFailed', { score: outcome.scorePct, passPct: outcome.passPct })}
      </p>
      <p className="text-sm text-cdc-ink">{t('learn.exam.resultScore', { correct: outcome.correct, total: outcome.total })}</p>
      {outcome.expired && <p className="text-sm text-cdc-muted">{t('learn.exam.expired')}</p>}
      {outcome.flagged > 0 && <p className="inline-flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300"><ShieldAlert className="w-4 h-4" aria-hidden />{t('learn.exam.flagged')}</p>}
      {outcome.topics && outcome.topics.length > 0 && (
        <div>
          <p className="text-sm font-bold text-cdc-ink">{t('learn.exam.byTopic')}</p>
          <ul className="mt-1 space-y-1">
            {outcome.topics.map((row) => (
              <li key={row.topic} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-cdc-ink"><MentorInline text={row.topic} /></span>
                <span className={`tabular-nums font-bold ${row.correct === row.total ? 'text-emerald-700 dark:text-emerald-300' : 'text-cdc-muted'}`}>{row.correct}/{row.total}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!outcome.passed && <p className="text-sm text-cdc-muted">{t('learn.exam.retakeHint')}</p>}
    </div>
  );
}
