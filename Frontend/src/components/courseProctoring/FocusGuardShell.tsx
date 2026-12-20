/**
 * Focus Guard shell - wraps the lesson area (or the exam) of an individual AI-agent course.
 * Unguarded courses (live workshops, ordinary teacher-made mentor courses, admins previewing) render their children
 * untouched. For a guarded course it shows the rules first, then renders the children with: no text selection on the
 * teaching content (typed text in inputs stays selectable), a watermark, the warning banner "Warning n/max" and, when a
 * lesson hits the limit, a pause screen. Violation detection itself lives in useFocusGuard.ts.
 * `transport` (optional) points the guard at another log: the group final exam of a mentor course (per attempt).
 */
import { ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { AlertTriangle, Loader2, PauseCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ProctoringContext } from '../../services/courseProctoringService';
import FocusGuardWatermark from './FocusGuardWatermark';
import ProctoringRulesGate from './ProctoringRulesGate';
import { GuardTransport, useFocusGuard } from './useFocusGuard';

interface Props {
  /** Catalog course id, or the mentor course id of an AI lesson page. */
  courseId: string | null;
  /** The open lesson; null while none is open (and for the exam). */
  lessonId?: string | null;
  context: ProctoringContext;
  /** Apply the guard to what is on screen now. Default true. */
  enforce?: boolean;
  /** Watch for violations (a lesson is open / the exam is running). Default: a lesson is open, or context is EXAM. */
  listening?: boolean;
  /**
   * When the guard's state cannot be loaded (network / server error) show the page anyway while the hook keeps retrying.
   * Default true: a page that may well be unguarded (an ordinary mentor course) must not lose its lessons to a failed request.
   * Pass false where the course is known to be guarded (the exam): show a retry box instead of an unguarded start button.
   */
  failOpen?: boolean;
  /** Another guard log than the catalog one (keep it stable: useMemo). */
  transport?: GuardTransport;
  children: ReactNode;
}

// Counts down from the server's remainingMs, measured from when that answer arrived (client elapsed time only: the PC
// clock is never compared with a server timestamp, so a clock that is ahead or behind cannot change the pause).
function Countdown({ remainingMs, since }: { remainingMs: number; since: number }) {
  const leftNow = () => Math.max(0, remainingMs - (Date.now() - since));
  const [left, setLeft] = useState(leftNow);
  useEffect(() => {
    setLeft(leftNow());
    const timer = setInterval(() => setLeft(leftNow()), 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingMs, since]);
  const total = Math.ceil(left / 1000);
  return <>{`${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`}</>;
}

export default function FocusGuardShell({ courseId, lessonId = null, context, enforce = true, listening, failOpen = true, transport, children }: Props) {
  const { t } = useTranslation('courseProctoring');
  const { user } = useAuth();
  const guard = useFocusGuard({ courseId, lessonId, context, enforce, listening: listening ?? (context === 'EXAM' || !!lessonId), transport });
  const { status, view, banner } = guard;

  if (!enforce || !courseId) return <>{children}</>;

  if (status === 'idle' || status === 'loading') {
    return <p className="inline-flex items-center gap-2 text-sm text-cdc-muted"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('loading')}</p>;
  }
  if (status === 'error' && !view) {
    if (failOpen) return <>{children}</>;
    return (
      <div role="alert" className="text-sm">
        <p className="font-semibold text-red-600">{t('retryHint')}</p>
        <button type="button" onClick={guard.retry} className="mt-2 rounded-lg border border-cdc-border bg-cdc-surface px-3 py-1.5 text-sm font-bold text-cdc-ink cursor-pointer">{t('retry')}</button>
      </div>
    );
  }
  if (!view?.enabled) return <>{children}</>;

  if (!view.rulesAccepted) {
    return (
      <ProctoringRulesGate
        maxWarnings={view.maxWarnings}
        accepting={guard.accepting}
        failed={guard.acceptFailed}
        onAccept={guard.acceptRules}
      />
    );
  }

  return (
    <div data-focus-guard className="relative select-none [&_input]:select-text [&_textarea]:select-text [-webkit-touch-callout:none]">
      {children}
      <FocusGuardWatermark user={user} />

      {banner && (
        <div role="alert" className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-bold text-white shadow-lg">
          <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden />
          {banner.limit ? t('warning.limit', { max: banner.max }) : t(`warning.${banner.kind}`, { count: banner.count, max: banner.max })}
        </div>
      )}

      {context === 'EXAM' && view.flagged > 0 && (
        <p role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-amber-300 shadow-lg">{t('exam.flagged')}</p>
      )}

      {view.paused && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="focus-guard-pause-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="max-w-md rounded-2xl bg-cdc-surface p-6 text-center text-cdc-ink shadow-2xl">
            <PauseCircle className="mx-auto w-10 h-10 text-amber-500" aria-hidden />
            <h2 id="focus-guard-pause-title" className="mt-3 text-lg font-extrabold">{t('pause.title')}</h2>
            <p className="mt-2 text-sm">{t('pause.body')}</p>
            <p className="mt-2 text-3xl font-extrabold tabular-nums"><Countdown remainingMs={view.remainingMs} since={guard.viewAt} /></p>
            <p className="mt-3 text-xs text-cdc-muted">{t('pause.review')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
