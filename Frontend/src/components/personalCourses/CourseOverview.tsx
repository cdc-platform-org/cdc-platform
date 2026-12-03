/**
 * "Lego Aia" - one personal course at /dashboard/my-learning/[courseId]: Aia's syllabus (modules -> lessons), the goal and where the
 * material came from, the deadline, the priority controls and the way into each lesson. A course that cannot be learned right now
 * (saved idea, no pass, ...) is shown as a read-only syllabus preview; the lock reason comes from the server.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Check } from 'lucide-react';
import { CourseDetail, Priority } from '../../services/personalCourseService';
import { getCourse } from '../../services/personalCourseService';
import { CARD_CLASS, ProgressBar } from '../dashboard/home/dashboardShared';
import PriorityDialog from './PriorityDialog';
import { PRIORITY_ORDER, PriorityBadge, daysLeftText } from './shared';
import { usePriorityMove } from './usePriorityMove';

export default function CourseOverview({ courseId }: { courseId: string }) {
  const { t } = useTranslation('personalCourses');
  const router = useRouter();
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await getCourse(courseId));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [courseId]);
  useEffect(() => {
    void load();
  }, [load]);
  const { busyId, conflict, setConflict, message, move } = usePriorityMove(t, detail?.offers, load);

  if (failed && !detail) {
    return (
      <div className={`${CARD_CLASS} p-6 text-center`}>
        <p className="text-sm text-cdc-muted">{t('loadFailed')}</p>
        <button type="button" onClick={() => void load()} className="vip-btn-primary mt-3 cursor-pointer">{t('retry')}</button>
      </div>
    );
  }
  if (!detail) return <p className="text-sm text-cdc-muted">{t('loading')}</p>;

  const { course } = detail;
  const open = course.status === 'ACTIVE';
  const deadline = daysLeftText(t, course.daysLeft);

  return (
    <div className="space-y-5">
      {router.query.adjusted === '1' && <p role="status" className="rounded-xl bg-cdc-primary-soft p-3 text-sm text-cdc-primary-ink">{t('screening.adjusted')}</p>}

      <div>
        <PriorityBadge priority={course.priority} t={t} />
        <h1 className="mt-2 text-2xl font-extrabold text-cdc-ink">{course.title}</h1>
        {detail.summary && <p className="mt-1 text-sm text-cdc-muted">{detail.summary}</p>}
      </div>

      <div className={`${CARD_CLASS} space-y-3 p-4`}>
        <div>
          <p className="text-xs font-bold text-cdc-muted">{t('overview.goal')}</p>
          <p className="text-sm text-cdc-ink">{course.goal}</p>
        </div>
        <div>
          <div className="mb-1.5 flex justify-between text-xs font-semibold text-cdc-muted">
            <span>{t('course.progress', { done: course.completedLessons, total: course.lessonCount })}</span>
            <span className="text-cdc-ink">{course.progressPercent}%</span>
          </div>
          <ProgressBar percent={course.progressPercent} />
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-cdc-muted">
          {deadline && <span>{deadline}</span>}
          <span>{course.grounded ? t('course.grounded') : t('course.general')}</span>
        </div>
        {detail.sources.length > 0 && (
          <p className="text-xs text-cdc-muted">{t('overview.sources')}: {detail.sources.join(', ')}</p>
        )}
        {course.lockReason && <p className="text-sm font-semibold text-cdc-ink">{course.lockReason === 'BACKLOG' ? t('overview.previewNote') : t(`course.lock.${course.lockReason}`)}</p>}
      </div>

      {open && (
        <div>
          <p className="mb-2 text-xs font-bold text-cdc-muted">{t('overview.priorityTitle')}</p>
          <div className="flex flex-wrap gap-2">
            {PRIORITY_ORDER.map((p: Priority) => (
              <button
                key={p}
                type="button"
                disabled={busyId === course.id || course.priority === p}
                onClick={() => void move(course.id, p)}
                aria-pressed={course.priority === p}
                className={`${course.priority === p ? 'vip-btn-primary' : 'vip-btn-secondary'} cursor-pointer disabled:cursor-default`}
              >
                {t(`priority.${p}.badge`)}
              </button>
            ))}
          </div>
          {message && <p role="alert" className="mt-2 text-sm text-red-600">{message}</p>}
        </div>
      )}

      <section aria-labelledby="pc-modules">
        <h2 id="pc-modules" className="mb-3 text-base font-extrabold text-cdc-ink">{t('overview.modules')}</h2>
        <div className="space-y-4">
          {detail.modules.map((m, mi) => (
            <div key={m.id} className={`${CARD_CLASS} p-4`}>
              <h3 className="font-bold text-cdc-ink">{mi + 1}. {m.title}</h3>
              {m.summary && <p className="mt-0.5 text-sm text-cdc-muted">{m.summary}</p>}
              <ul className="mt-3 divide-y divide-cdc-border">
                {m.lessons.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2 py-2.5">
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-white ${l.completed ? 'border-cdc-primary bg-cdc-primary' : 'border-cdc-border'}`} aria-label={l.completed ? t('overview.done') : undefined}>
                      {l.completed && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      {course.canLearn ? (
                        <Link href={`/dashboard/my-learning/lessons/${l.id}`} className="text-sm font-semibold text-cdc-ink no-underline hover:underline">{l.title}</Link>
                      ) : (
                        <span className="text-sm font-semibold text-cdc-ink">{l.title}</span>
                      )}
                      {l.objective && <p className="text-xs text-cdc-muted">{l.objective}</p>}
                    </div>
                    <span className="text-xs text-cdc-muted">{t('overview.minutes', { n: l.minutes })}</span>
                    {l.quizScore !== null && <span className="cdc-chip">{l.quizScore}%</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {conflict && <PriorityDialog conflict={conflict} busy={busyId === conflict.courseId} onSwap={() => void move(conflict.courseId, conflict.target, true)} onClose={() => setConflict(null)} />}
    </div>
  );
}
