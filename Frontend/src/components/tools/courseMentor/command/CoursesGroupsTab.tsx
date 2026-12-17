/**
 * "My courses & groups" tab: one card per mentor course (= one group with its
 * join code) with student count, unlocked-lessons progress, class mastery and
 * quick actions (manage, unlock next lesson, copy the invite link).
 */
import { useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Check, ChevronRight, Link2, Unlock } from 'lucide-react';
import StatusChip from '../StatusChip';
import GroupCapacityBadge from '../GroupCapacityBadge';
import { CourseRollup } from './useMentorCommandData';
import { unlockLessons, apiErrorMessage } from '../../../../services/courseMentorService';
import { masteryTone } from './masteryTone';

interface Props { courses: CourseRollup[]; onChanged: () => void; onNewCourse: () => void }

export default function CoursesGroupsTab({ courses, onChanged, onNewCourse }: Props) {
  const { t } = useTranslation('courseMentor');
  const [copied, setCopied] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const copyInvite = async (c: CourseRollup) => {
    const url = `${window.location.origin}/dashboard/tools/course-mentor/learn?code=${encodeURIComponent(c.course.joinCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(c.course.id);
      window.setTimeout(() => setCopied((cur) => (cur === c.course.id ? null : cur)), 2000);
    } catch {
      setError(t('command.copyFailed'));
    }
  };

  const unlockNext = async (c: CourseRollup) => {
    setBusyId(c.course.id);
    setError(null);
    try {
      await unlockLessons(c.course.id, { scope: 'group', mode: 'next' });
      onChanged();
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.generic')));
    } finally {
      setBusyId(null);
    }
  };

  if (courses.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-cdc-border p-8 text-center">
        <p className="text-sm text-cdc-muted mb-3">{t('command.courses.empty')}</p>
        <button type="button" onClick={onNewCourse} className="rounded-xl bg-cdc-primary px-4 py-2.5 text-sm font-bold text-white border-none cursor-pointer">{t('actions.newCourse')}</button>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {courses.map((c) => {
        const live = c.course.status === 'ACTIVE';
        const pct = c.totalLessons ? Math.round((c.unlockedLessons / c.totalLessons) * 100) : 0;
        return (
          <article key={c.course.id} className="rounded-2xl border border-cdc-border bg-cdc-surface p-4">
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <Link href={`/dashboard/tools/course-mentor/${c.course.id}`} className="font-extrabold text-cdc-ink no-underline hover:text-cdc-primary truncate block">{c.course.title}</Link>
                <p className="text-xs text-cdc-muted">{c.course.startDate} – {c.course.endDate} · {t('command.courses.code')}: <span className="font-bold tracking-widest">{c.course.joinCode}</span></p>
              </div>
              <StatusChip status={c.course.status} />
            </div>
            {live && (
              <>
                <div className="mt-3 grid sm:grid-cols-3 gap-3 text-sm">
                  {c.course.capacity
                    ? <p><GroupCapacityBadge capacity={{ ...c.course.capacity, used: c.students, full: c.students >= c.course.capacity.max }} /></p>
                    : <p><span className="font-extrabold text-cdc-ink">{t('command.courses.studentsCount', { count: c.students })}</span></p>}
                  <p>
                    <span className="font-extrabold text-cdc-ink">{t('command.courses.unlocked', { open: c.unlockedLessons, total: c.totalLessons })}</span>
                    <span className="block mt-1 h-1.5 rounded-full bg-cdc-bg overflow-hidden"><span className="block h-full bg-cdc-primary" style={{ width: `${pct}%` }} /></span>
                  </p>
                  <p>
                    <span className="text-cdc-muted">{t('command.courses.classMastery')}: </span>
                    <span className={`font-extrabold ${masteryTone(c.avgMastery).text}`}>{c.avgMastery === null ? '—' : `${c.avgMastery}%`}</span>
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/dashboard/tools/course-mentor/${c.course.id}`} className="inline-flex items-center gap-1.5 rounded-xl border border-cdc-border px-3 py-2 text-xs font-bold text-cdc-ink no-underline">
                    {t('command.actions.manageGroup')}<ChevronRight className="w-3.5 h-3.5" aria-hidden />
                  </Link>
                  <button type="button" disabled={busyId === c.course.id || c.unlockedLessons >= c.totalLessons} onClick={() => unlockNext(c)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cdc-border bg-transparent px-3 py-2 text-xs font-bold text-cdc-ink cursor-pointer disabled:opacity-50">
                    <Unlock className="w-3.5 h-3.5" aria-hidden />{t('command.actions.unlockLessons')}
                  </button>
                  <button type="button" onClick={() => copyInvite(c)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cdc-border bg-transparent px-3 py-2 text-xs font-bold text-cdc-ink cursor-pointer">
                    {copied === c.course.id ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Link2 className="w-3.5 h-3.5" aria-hidden />}
                    {copied === c.course.id ? t('command.actions.copied') : t('command.actions.invite')}
                  </button>
                </div>
              </>
            )}
          </article>
        );
      })}
    </div>
  );
}
