/**
 * "Weak topics & analytics" tab: per group, where students scored under the
 * mastery bar (wrong-rate bars, students still weak), how many finished their
 * remediation loop, and one-click "unlock next lesson" for the group or a student.
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Unlock } from 'lucide-react';
import { CourseRollup } from './useMentorCommandData';
import { unlockLessons, apiErrorMessage } from '../../../../services/courseMentorService';
import { MentorInline } from '../MentorMarkdown';

export default function WeakTopicsTab({ courses, onChanged }: { courses: CourseRollup[]; onChanged: () => void }) {
  const { t } = useTranslation('courseMentor');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = courses.filter((c) => c.course.status === 'ACTIVE' && c.analytics);
  if (live.length === 0) return <p className="text-sm text-cdc-muted">{t('command.weak.empty')}</p>;

  const unlock = async (courseId: string, scope: 'group' | 'student', enrollmentId?: string) => {
    const key = `${courseId}:${enrollmentId ?? 'group'}`;
    setBusy(key);
    setError(null);
    try {
      await unlockLessons(courseId, { scope, enrollmentId, mode: 'next' });
      onChanged();
    } catch (err) {
      setError(apiErrorMessage(err, t('errors.generic')));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {live.map((c) => {
        const a = c.analytics!;
        // Remediation loop completion: of the students with an open weak spot or a remedial history, how many did remedial work.
        const needing = a.students.filter((s) => s.weakTopics.length > 0 || s.remedialDone > 0);
        const done = needing.filter((s) => s.remedialDone > 0).length;
        const loopPct = needing.length ? Math.round((done / needing.length) * 100) : null;
        return (
          <section key={c.course.id} className="rounded-2xl border border-cdc-border bg-cdc-surface p-4">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <h3 className="flex-1 font-extrabold text-cdc-ink min-w-[10rem]">{c.course.title}</h3>
              <button type="button" disabled={busy === `${c.course.id}:group` || c.unlockedLessons >= c.totalLessons} onClick={() => unlock(c.course.id, 'group')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cdc-primary px-3 py-2 text-xs font-bold text-white border-none cursor-pointer disabled:opacity-50">
                <Unlock className="w-3.5 h-3.5" aria-hidden />{t('command.weak.unlockGroup')}
              </button>
            </div>
            <p className="text-sm text-cdc-muted mb-3">
              {t('command.weak.loopRate')}: <span className="font-extrabold text-cdc-ink">{loopPct === null ? '—' : `${loopPct}%`}</span>
              {' · '}{t('command.weak.studentsWeak', { count: a.summary.studentsWithWeakSpots })}
            </p>
            {a.topStruggling.length === 0 ? (
              <p className="text-sm text-cdc-muted">{t('command.weak.noTopics')}</p>
            ) : (
              <ul className="space-y-2.5 mb-4">
                {a.topStruggling.slice(0, 8).map((w) => (
                  <li key={w.topic}>
                    <div className="flex justify-between text-sm"><span className="font-semibold text-cdc-ink"><MentorInline text={w.topic} /></span><span className="text-cdc-muted">{Math.round(w.wrongRate * 100)}% · {t('command.weak.stillWeak', { count: w.stillWeak })}</span></div>
                    <div className="h-2 rounded-full bg-cdc-bg overflow-hidden"><div className="h-full bg-amber-500" style={{ width: `${Math.min(100, Math.round(w.wrongRate * 100))}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
            {a.students.some((s) => s.weakTopics.length > 0) && (
              <ul className="divide-y divide-cdc-border border-t border-cdc-border">
                {a.students.filter((s) => s.weakTopics.length > 0).map((s) => (
                  <li key={s.enrollmentId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="flex-1 min-w-[8rem] font-semibold text-cdc-ink">{s.name}</span>
                    <span className="text-xs text-cdc-muted">{s.weakTopics.map((w) => w.topic).join(', ')}</span>
                    <button type="button" disabled={busy === `${c.course.id}:${s.enrollmentId}`} onClick={() => unlock(c.course.id, 'student', s.enrollmentId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-cdc-border bg-transparent px-2.5 py-1.5 text-xs font-bold text-cdc-ink cursor-pointer disabled:opacity-50">
                      <Unlock className="w-3 h-3" aria-hidden />{t('command.weak.unlockStudent')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
