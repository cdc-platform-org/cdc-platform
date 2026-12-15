/**
 * /dashboard overview widget for the Personal Mentor Panel: active courses,
 * groups, students and remediation alerts for a mentor, plus quick links to the
 * panel and the student workspace. Numbers come from useMentorCommandData
 * (owned by pages/dashboard.tsx so the sidebar badge shares the same fetch).
 */
import Link from 'next/link';
import { ArrowRight, BookOpen, GraduationCap, Users } from 'lucide-react';
import { MentorCommandData } from '../../tools/courseMentor/command/useMentorCommandData';
import { SupportedLocale } from '../../../utils/locale';

export default function MentorPanelCard({ lang, mentor }: { lang: SupportedLocale; mentor: MentorCommandData }) {
  const ka = lang === 'ka';
  const { kpi, studentCourses, teacherCourses } = mentor;
  // Nothing to show for users who neither teach nor study in the mentor tool.
  if (mentor.loading || (teacherCourses.length === 0 && studentCourses.length === 0)) return null;
  const stats = [
    { label: ka ? 'აქტიური კურსები' : 'Active courses', value: kpi.activeCourses, icon: BookOpen },
    { label: ka ? 'ჯგუფები' : 'Groups', value: kpi.groups, icon: GraduationCap },
    { label: ka ? 'სტუდენტები' : 'Students', value: kpi.students, icon: Users },
  ];
  return (
    <section className="rounded-card border border-cdc-border bg-cdc-surface shadow-card p-5">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <h2 className="flex-1 text-lg font-extrabold text-cdc-ink">{ka ? 'პირადი მენტორის პანელი' : 'Personal Mentor Panel'}</h2>
        {kpi.remediation > 0 && (
          <span className="rounded-lg bg-amber-100 text-amber-800 px-2.5 py-1 text-xs font-bold">
            {ka ? `${kpi.remediation} სტუდენტს სჭირდება გამეორება` : `${kpi.remediation} need remediation`}
          </span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-3 mb-4">
        {stats.map(({ label, value, icon: Icon }) => (
          <div key={label} className="rounded-xl bg-cdc-bg p-3">
            <Icon className="w-4 h-4 text-cdc-primary mb-1" aria-hidden />
            <p className="text-xl font-extrabold text-cdc-ink">{value}</p>
            <p className="text-xs text-cdc-muted">{label}</p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/dashboard/tools/course-mentor" className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-4 py-2.5 text-sm font-bold text-white no-underline">
          {ka ? 'მენტორის პანელის გახსნა' : 'Open Mentor Panel'}<ArrowRight className="w-4 h-4" aria-hidden />
        </Link>
        <Link href="/dashboard/tools/course-mentor?tab=learning" className="inline-flex items-center gap-2 rounded-xl border border-cdc-border px-4 py-2.5 text-sm font-bold text-cdc-ink no-underline">
          {ka ? 'სტუდენტის სივრცე' : 'Student workspace'}{studentCourses.length > 0 && <span className="text-cdc-muted">({studentCourses.length})</span>}
        </Link>
      </div>
    </section>
  );
}
