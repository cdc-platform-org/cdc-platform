/**
 * "Lego Aia" - the learner's board at /dashboard/my-learning: the "+ New learning goal / idea" button (opens Aia's screening), the plan
 * banner, Aia's step for today for the focus course, an offer to start the next saved idea once the focus course is done, and the
 * courses grouped by priority (Focus now / Parallel / Saved ideas) with the moves between them. The server decides what is allowed;
 * a refused move opens the dialog with Aia's offers (finish the current course / switch / 30-day pass).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Board, CourseCard, CourseDetail, archiveCourse, getBoard } from '../../services/personalCourseService';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';
import CourseRow from './CourseRow';
import PlanBanner from './PlanBanner';
import PriorityDialog from './PriorityDialog';
import ScreeningDialog from './ScreeningDialog';
import { PRIORITY_ORDER, errorText } from './shared';
import { usePriorityMove } from './usePriorityMove';

export default function PersonalCoursesBoard() {
  const { t } = useTranslation('personalCourses');
  const router = useRouter();
  const [board, setBoard] = useState<Board | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showScreening, setShowScreening] = useState(false);
  const autoOpened = useRef(false);

  const load = useCallback(async () => {
    try {
      setBoard(await getBoard());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);
  const { busyId, setBusyId, conflict, setConflict, message, setMessage, move } = usePriorityMove(t, board?.offers, load);

  useEffect(() => {
    void load();
  }, [load]);

  // The dashboard card links here with ?new=1: open Aia's screening straight away (once, and only if a course can be built).
  useEffect(() => {
    if (board && router.isReady && router.query.new === '1' && !autoOpened.current) {
      autoOpened.current = true;
      if (board.canCreate) setShowScreening(true);
    }
  }, [board, router.isReady, router.query.new]);

  async function archive(course: CourseCard) {
    setBusyId(course.id);
    setMessage(null);
    try {
      await archiveCourse(course.id);
      await load();
    } catch (err) {
      setMessage(errorText(t, err));
    } finally {
      setBusyId(null);
    }
  }

  function created(course: CourseDetail) {
    setShowScreening(false);
    void router.push(`/dashboard/my-learning/${course.course.id}${course.priorityAdjusted ? '?adjusted=1' : ''}`);
  }

  if (loadFailed && !board) {
    return (
      <div className={`${CARD_CLASS} p-6 text-center`}>
        <p className="text-sm text-cdc-muted">{t('loadFailed')}</p>
        <button type="button" onClick={() => void load()} className="vip-btn-primary mt-3 cursor-pointer">{t('retry')}</button>
      </div>
    );
  }
  if (!board) return <p className="text-sm text-cdc-muted">{t('loading')}</p>;

  const open = board.courses.filter((c) => c.status === 'ACTIVE');
  const done = board.courses.filter((c) => c.status === 'COMPLETED');
  const idea = board.suggestion ? board.courses.find((c) => c.id === board.suggestion!.courseId) : undefined;
  const step = board.nextStep;
  const blockedReason = board.plan.tier === 'NONE' ? t('errors.PLAN_REQUIRED') : !board.canCreate ? t('errors.COURSE_LIMIT') : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-cdc-ink">{t('pageTitle')}</h1>
          <p className="mt-1 text-sm text-cdc-muted">{t('pageSubtitle')}</p>
        </div>
        <button type="button" onClick={() => setShowScreening(true)} disabled={!board.canCreate} title={blockedReason} className="vip-btn-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-60">
          {t('newGoal')}
        </button>
      </div>

      <PlanBanner plan={board.plan} offers={board.offers} onTrialStarted={() => void load()} />
      {message && <p role="alert" className="text-sm text-red-600">{message}</p>}

      {step && (
        <div className={`${CARD_CLASS} border-orange-200 p-4`}>
          <p className="text-xs font-bold text-orange-700">🔥 {t('next.title')}</p>
          <p className="mt-1 font-bold text-cdc-ink">{t('next.lesson', { lesson: step.lessonTitle, course: step.courseTitle })}</p>
          {step.behind ? (
            <p className="mt-1 text-sm text-orange-700">{t('next.behind')}</p>
          ) : (
            step.lessonsPerDay !== null && <p className="mt-1 text-sm text-cdc-muted">{t('next.pace', { n: step.lessonsPerDay })}</p>
          )}
          <Link href={`/dashboard/my-learning/lessons/${step.lessonId}`} className="vip-btn-primary mt-3 inline-block no-underline">{t('next.continue')}</Link>
        </div>
      )}

      {idea && board.suggestion && (
        <div className={`${CARD_CLASS} border-cdc-primary p-4`}>
          <p className="font-bold text-cdc-ink">{t('suggest.title')}</p>
          <p className="mt-1 text-sm text-cdc-muted">{idea.title}</p>
          <button type="button" onClick={() => void move(idea.id, 'FOCUS_NOW')} disabled={busyId === idea.id} className="vip-btn-primary mt-3 cursor-pointer disabled:opacity-60">{t('suggest.start')}</button>
        </div>
      )}

      {PRIORITY_ORDER.map((priority) => {
        const rows = open.filter((c) => c.priority === priority);
        // A single-course plan has no parallel list: show it only if the learner still has courses there (e.g. after a pass ended).
        if (priority === 'ACTIVE' && board.plan.tier !== 'MONTHLY' && rows.length === 0) return null;
        return (
          <section key={priority} aria-labelledby={`pc-group-${priority}`}>
            <h2 id={`pc-group-${priority}`} className="text-base font-extrabold text-cdc-ink">{t(`priority.${priority}.badge`)}</h2>
            <p className="mb-2 text-xs text-cdc-muted">{t(`priority.${priority}.hint`)}</p>
            {rows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-cdc-border p-4 text-sm text-cdc-muted">{t(`empty.${priority}`)}</p>
            ) : (
              <div className="space-y-3">
                {rows.map((c) => <CourseRow key={c.id} course={c} busy={busyId === c.id} onMove={(course, target) => void move(course.id, target)} onArchive={(course) => void archive(course)} />)}
              </div>
            )}
          </section>
        );
      })}

      {done.length > 0 && (
        <section aria-labelledby="pc-group-done">
          <h2 id="pc-group-done" className="mb-2 text-base font-extrabold text-cdc-ink">{t('course.completed')}</h2>
          <div className="space-y-3">
            {done.map((c) => <CourseRow key={c.id} course={c} busy={false} onMove={() => undefined} onArchive={() => undefined} />)}
          </div>
        </section>
      )}

      {showScreening && <ScreeningDialog onClose={() => setShowScreening(false)} onCreated={created} />}
      {conflict && (
        <PriorityDialog
          conflict={conflict}
          busy={busyId === conflict.courseId}
          onSwap={() => void move(conflict.courseId, conflict.target, true)}
          onClose={() => setConflict(null)}
        />
      )}
    </div>
  );
}
