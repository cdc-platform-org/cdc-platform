/**
 * "Lego Aia" - one course on the board: title, priority badge, progress, deadline, why it is locked (if it is), and the moves the
 * learner may make: open / start now / change priority / archive. The server decides what is allowed (a refused move comes back as a
 * code and the board shows the right dialog); this row only offers the three priorities and archive.
 */
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { CourseCard, Priority } from '../../services/personalCourseService';
import { CARD_CLASS, ProgressBar } from '../dashboard/home/dashboardShared';
import { CourseTitleLink, PriorityBadge, daysLeftText } from './shared';

interface Props {
  course: CourseCard;
  busy: boolean;
  onMove: (course: CourseCard, target: Priority) => void;
  onArchive: (course: CourseCard) => void;
}

export default function CourseRow({ course, busy, onMove, onArchive }: Props) {
  const { t } = useTranslation('personalCourses');
  const open = course.status === 'ACTIVE';
  const deadline = daysLeftText(t, course.daysLeft);
  const moves: Array<{ target: Priority; label: string }> = [];
  if (open && course.priority !== 'FOCUS_NOW') moves.push({ target: 'FOCUS_NOW', label: course.priority === 'BACKLOG' ? t('course.start') : t('course.moveFocus') });
  if (open && course.priority !== 'ACTIVE') moves.push({ target: 'ACTIVE', label: t('course.moveActive') });
  if (open && course.priority !== 'BACKLOG') moves.push({ target: 'BACKLOG', label: t('course.moveBacklog') });

  return (
    <div className={`${CARD_CLASS} p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <PriorityBadge priority={course.priority} t={t} />
          <h3 className="mt-2 text-base">
            <CourseTitleLink id={course.id} title={course.title} />
          </h3>
          <p className="mt-0.5 line-clamp-2 text-sm text-cdc-muted">{course.goal}</p>
        </div>
        {course.status === 'COMPLETED' && <span className="cdc-chip">{t('course.completed')}</span>}
        {open && course.priority === 'BACKLOG' && <span className="cdc-chip">{t('course.preview')}</span>}
      </div>

      <div className="mt-3">
        <div className="mb-1.5 flex justify-between text-xs font-semibold text-cdc-muted">
          <span>{t('course.progress', { done: course.completedLessons, total: course.lessonCount })}</span>
          <span className="text-cdc-ink">{course.progressPercent}%</span>
        </div>
        <ProgressBar percent={course.progressPercent} />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-cdc-muted">
        {deadline && <span className={course.daysLeft !== null && course.daysLeft <= 3 ? 'font-bold text-orange-700' : ''}>{deadline}</span>}
        <span>{course.grounded ? t('course.grounded') : t('course.general')}</span>
        {course.lockReason && course.lockReason !== 'COMPLETED' && <span className="font-semibold">{t(`course.lock.${course.lockReason}`)}</span>}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {open && (
          <button
            type="button"
            onClick={() => window.confirm(t('course.confirmArchive')) && onArchive(course)}
            disabled={busy}
            className="mr-auto cursor-pointer border-none bg-transparent text-xs font-semibold text-cdc-muted hover:text-cdc-ink hover:underline disabled:opacity-60"
          >
            {t('course.archive')}
          </button>
        )}
        {moves.map((m) => (
          <button key={m.target} type="button" onClick={() => onMove(course, m.target)} disabled={busy} className={`${m.target === 'FOCUS_NOW' && course.priority === 'BACKLOG' ? 'vip-btn-primary' : 'vip-btn-secondary'} cursor-pointer disabled:opacity-60`}>
            {m.label}
          </button>
        ))}
        <Link href={`/dashboard/my-learning/${course.id}`} className="vip-btn-secondary no-underline">
          {course.canLearn ? (course.completedLessons > 0 && open ? t('course.continue') : t('course.open')) : t('course.syllabus')}
        </Link>
      </div>
    </div>
  );
}
