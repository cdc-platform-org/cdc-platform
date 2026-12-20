/**
 * /dashboard/tools/course-mentor/learn/:courseId/exam — the group final exam of a mentor course (Backend
 * finalExamService.ts, client src/services/courseMentorDrillService.ts). Opens once every lesson is done and no weak topic
 * is left (the "repeat your weak topics" gate, learn/drill/WeakTopicsGate.tsx); questions come from the course's question
 * banks and are graded by code. Always under the Focus Guard with the attempt's own log (FocusGuardShell `transport`):
 * rules first (accepting them starts the timer), then the attempt (learn/drill/ExamAttempt.tsx), then the result.
 * AI-led catalog courses link to their own exam (/courses/:id/exam). Hidden while MENTOR_DRILL_ENABLED is off.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { GetServerSideProps } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { GraduationCap, Loader2, Lock, ShieldCheck, Play } from 'lucide-react';
import ProtectedRoute from '../../../../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../../../../src/components/common/ToolErrorBoundary';
import SEOHead from '../../../../../../src/components/seo/SEOHead';
import ToolShell, { ToolPageHeader } from '../../../../../../src/components/tools/ToolShell';
import FocusGuardShell from '../../../../../../src/components/courseProctoring/FocusGuardShell';
import ExamAttempt, { ExamOutcome, ExamResultCard } from '../../../../../../src/components/tools/courseMentor/learn/drill/ExamAttempt';
import { examBlockText, isDrillDisabled } from '../../../../../../src/components/tools/courseMentor/learn/drill/drillLib';
import { apiErrorMessage } from '../../../../../../src/services/courseMentorService';
import { mentorErrorKey } from '../../../../../../src/services/mentorPassService';
import { FinalExamView, getExamGuard, getFinalExam, reportExamGuardEvent, startFinalExam } from '../../../../../../src/services/courseMentorDrillService';

const PREPARING_POLL_MS = 8000;

function FinalExam({ courseId }: { courseId: string }) {
  const { t } = useTranslation('courseMentor');
  const { locale } = useRouter();
  const [view, setView] = useState<FinalExamView | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ExamOutcome | null>(null);
  const [starting, setStarting] = useState(false);

  const errorText = useCallback((err: unknown) => {
    const key = mentorErrorKey(err);
    return key ? t(key) : apiErrorMessage(err, t('errors.generic'));
  }, [t]);

  const load = useCallback(async () => {
    try {
      setView(await getFinalExam(courseId));
      setError(null);
    } catch (err) {
      if (isDrillDisabled(err)) setDisabled(true);
      else setError(errorText(err));
    }
  }, [courseId, errorText]);
  useEffect(() => { load(); }, [load]);

  // The question banks are being written: look again in a moment (each visit starts at most one more bank).
  useEffect(() => {
    if (view?.state !== 'PREPARING' || attemptId) return;
    const timer = setTimeout(load, PREPARING_POLL_MS);
    return () => clearTimeout(timer);
  }, [view, attemptId, load]);

  // The guard of this attempt (stable per attempt, as useFocusGuard expects).
  const transport = useMemo(() => (attemptId ? {
    load: () => getExamGuard(attemptId),
    report: (eventType: Parameters<typeof reportExamGuardEvent>[1]) => reportExamGuardEvent(attemptId, eventType),
  } : undefined), [attemptId]);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      setAttemptId((await startFinalExam(courseId)).attemptId);
    } catch (err) {
      const open = (err as { response?: { data?: { attemptId?: string } } })?.response?.data?.attemptId;
      if (typeof open === 'string') setAttemptId(open);
      else {
        setError(errorText(err));
        load(); // the reason it is closed is shown from the fresh view
      }
    } finally {
      setStarting(false);
    }
  };

  const finished = useCallback((result: ExamOutcome) => {
    setOutcome(result);
    setAttemptId(null);
    load();
  }, [load]);

  const backHref = `/dashboard/tools/course-mentor/learn/${encodeURIComponent(courseId)}`;
  const back = <Link href={backHref} className="inline-flex text-sm font-bold text-cdc-primary">{t('learn.exam.back')}</Link>;

  if (disabled) {
    return <div className="space-y-3"><p className="text-sm text-cdc-muted">{t('learn.exam.disabled')}</p>{back}</div>;
  }
  if (!view) {
    return error ? <p role="alert" className="text-sm font-semibold text-red-600">{error}</p> : <Loader2 className="w-6 h-6 animate-spin text-cdc-muted" aria-label={t('loading')} />;
  }

  if (attemptId && transport) {
    return (
      <FocusGuardShell courseId={courseId} context="EXAM" failOpen={false} listening transport={transport}>
        <ExamAttempt attemptId={attemptId} onFinished={finished} />
      </FocusGuardShell>
    );
  }

  const block = view.block && view.block.code !== 'IN_PROGRESS' && view.block.code !== 'PASSED' ? examBlockText(view.block) : null;
  const blockValues = block && view.block?.code === 'COOLDOWN' ? { date: new Date(view.block.retryAt).toLocaleString(locale) } : block?.values;

  return (
    <div className="space-y-4">
      {outcome && <ExamResultCard outcome={outcome} />}
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}

      {view.state === 'CATALOG_EXAM' && view.catalogCourseId && (
        <div className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5 space-y-3">
          <p className="text-sm text-cdc-ink">{t('learn.exam.catalog')}</p>
          <Link href={`/courses/${encodeURIComponent(view.catalogCourseId)}/exam`} className="inline-flex rounded-xl bg-cdc-primary px-4 py-2 text-sm font-bold text-white no-underline">{t('learn.exam.catalogOpen')}</Link>
        </div>
      )}

      {view.state !== 'CATALOG_EXAM' && (
        <div className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5 space-y-3">
          <p className="text-sm text-cdc-ink">{t('learn.exam.rules', { questions: view.rules.questions, minutes: view.rules.minutes, passPct: view.rules.passPct })}</p>
          <p className="inline-flex items-start gap-2 text-sm text-cdc-muted"><ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />{t('learn.exam.guard', { max: view.rules.maxWarnings })}</p>

          {view.state === 'PASSED' && !outcome && <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">{t('learn.exam.passed')}</p>}
          {view.state === 'PREPARING' && (
            <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('learn.exam.preparing')}</p>
          )}
          {view.state === 'LOCKED' && block && (
            <p className="inline-flex items-start gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300"><Lock className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />{t(block.key, blockValues)}</p>
          )}
          {view.bankBlocked && <p className="text-xs text-cdc-muted">{t('learn.drill.bankBlocked')}</p>}

          {(view.state === 'READY' || view.state === 'IN_PROGRESS') && (
            <button type="button" onClick={view.block?.code === 'IN_PROGRESS' ? () => setAttemptId((view.block as { attemptId: string }).attemptId) : start} disabled={starting}
              className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
              {starting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Play className="w-4 h-4" aria-hidden />}
              {view.state === 'IN_PROGRESS' ? t('learn.exam.continue') : t('learn.exam.start')}
            </button>
          )}
        </div>
      )}

      {view.attempts.filter((a) => a.status !== 'IN_PROGRESS').length > 0 && (
        <div className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5">
          <p className="text-sm font-bold text-cdc-ink">{t('learn.exam.history')}</p>
          <ul className="mt-2 space-y-1">
            {view.attempts.filter((a) => a.status !== 'IN_PROGRESS').map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-cdc-muted">{new Date(a.submittedAt ?? a.startedAt).toLocaleString(locale)} · {t(`learn.exam.status.${a.status}`)}</span>
                <span className={`tabular-nums font-bold ${a.passed ? 'text-emerald-700 dark:text-emerald-300' : 'text-cdc-ink'}`}>{a.scorePct ?? 0}%{a.flagged > 0 ? ' ⚑' : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {back}
    </div>
  );
}

export default function MentorFinalExamPage() {
  const { t } = useTranslation('courseMentor');
  const router = useRouter();
  const courseId = typeof router.query.courseId === 'string' ? router.query.courseId : null;
  return (
    <>
      <SEOHead title={t('learn.exam.title')} description={t('learn.exam.subtitle')} noIndex />
      <ProtectedRoute>
        <ToolErrorBoundary>
          <ToolShell backHref={courseId ? `/dashboard/tools/course-mentor/learn/${encodeURIComponent(courseId)}` : '/dashboard/tools/course-mentor/learn'}>
            <ToolPageHeader icon={GraduationCap} accent="purple" title={t('learn.exam.title')} subtitle={t('learn.exam.subtitle')} />
            {courseId && <FinalExam courseId={courseId} />}
          </ToolShell>
        </ToolErrorBoundary>
      </ProtectedRoute>
    </>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'courseMentor', 'courseProctoring', 'aiCredits'])) },
});
