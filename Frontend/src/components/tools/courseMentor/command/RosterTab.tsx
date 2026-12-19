/**
 * "Groups & students" tab: every group (course) with its enrolled students —
 * progress %, last activity, mastery badge — and an inline drill-down into one
 * student's weak topics (from the analytics endpoint).
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { CourseRollup } from './useMentorCommandData';
import { masteryTone } from './masteryTone';
import { MentorInline } from '../MentorMarkdown';

export default function RosterTab({ courses }: { courses: CourseRollup[] }) {
  const { t } = useTranslation('courseMentor');
  const [openId, setOpenId] = useState<string | null>(null);
  const live = courses.filter((c) => c.course.status === 'ACTIVE' && c.overview);
  if (live.length === 0) return <p className="text-sm text-cdc-muted">{t('command.roster.empty')}</p>;

  return (
    <div className="space-y-6">
      {live.map((c) => {
        const analytics = new Map((c.analytics?.students ?? []).map((s) => [s.enrollmentId, s]));
        const students = c.overview?.students.filter((s) => s.active) ?? [];
        return (
          <section key={c.course.id}>
            <h3 className="font-extrabold text-cdc-ink mb-2">{c.course.title} <span className="text-xs font-semibold text-cdc-muted">· {c.course.capacity ? t('command.courses.capacity', { used: students.length, max: c.course.capacity.max }) : t('command.courses.studentsCount', { count: students.length })}</span></h3>
            {students.length === 0 ? (
              <p className="text-sm text-cdc-muted">{t('command.roster.noStudents', { code: c.course.joinCode })}</p>
            ) : (
              <ul className="rounded-2xl border border-cdc-border bg-cdc-surface divide-y divide-cdc-border overflow-hidden">
                {students.map((s) => {
                  const a = analytics.get(s.enrollmentId);
                  const tone = masteryTone(a?.quizAvg ?? null);
                  const pct = c.overview && c.overview.totalLessons ? Math.round((s.lessonsCompleted / c.overview.totalLessons) * 100) : 0;
                  const key = `${c.course.id}:${s.enrollmentId}`;
                  const open = openId === key;
                  return (
                    <li key={s.enrollmentId}>
                      <button type="button" onClick={() => setOpenId(open ? null : key)} aria-expanded={open}
                        className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left bg-transparent border-none cursor-pointer">
                        <span className="flex-1 min-w-[10rem]">
                          <span className="block text-sm font-bold text-cdc-ink">{s.name}</span>
                          <span className="block text-xs text-cdc-muted">{t('command.roster.lastActive')}: {s.lastActivity ? new Date(s.lastActivity).toLocaleDateString() : t('command.roster.never')}</span>
                        </span>
                        <span className="text-sm font-semibold text-cdc-ink w-24">{t('command.roster.progress')} {pct}%</span>
                        <span className={`text-xs font-bold rounded-lg px-2 py-1 ${tone.badge}`}>
                          {tone.level === 'none' ? t('command.roster.noData') : `${a?.quizAvg}% · ${t(tone.level === 'ok' ? 'command.roster.mastered' : 'command.roster.remediation')}`}
                        </span>
                        {open ? <ChevronUp className="w-4 h-4 text-cdc-muted" aria-hidden /> : <ChevronDown className="w-4 h-4 text-cdc-muted" aria-hidden />}
                      </button>
                      {open && (
                        <div className="px-4 pb-3 text-sm">
                          <p className="font-bold text-cdc-ink mb-1">{t('command.roster.weakTopics')}</p>
                          {a && a.weakTopics.length > 0 ? (
                            <ul className="flex flex-wrap gap-2">
                              {a.weakTopics.map((w) => (
                                <li key={w.topic} className="rounded-lg bg-amber-100 text-amber-800 px-2 py-1 text-xs font-semibold"><MentorInline text={w.topic} /> · {t(`command.topicStatus.${w.status}`)}</li>
                              ))}
                            </ul>
                          ) : <p className="text-cdc-muted">{t('command.roster.noWeak')}</p>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
