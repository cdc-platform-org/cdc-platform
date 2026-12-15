/**
 * Mentor command centre — top KPI strip (courses, groups, students, mastery,
 * students needing remediation). Numbers come from useMentorCommandData.
 */
import { useTranslation } from 'next-i18next';
import { AlertTriangle, BookOpen, GraduationCap, Target, Users } from 'lucide-react';
import { MentorKpi } from './useMentorCommandData';

export default function KpiBar({ kpi }: { kpi: MentorKpi }) {
  const { t } = useTranslation('courseMentor');
  const tiles = [
    { key: 'courses', value: String(kpi.activeCourses), icon: BookOpen, alert: false },
    { key: 'groups', value: String(kpi.groups), icon: GraduationCap, alert: false },
    { key: 'students', value: String(kpi.students), icon: Users, alert: false },
    { key: 'mastery', value: kpi.avgMastery === null ? '—' : `${kpi.avgMastery}%`, icon: Target, alert: false },
    { key: 'remediation', value: String(kpi.remediation), icon: AlertTriangle, alert: kpi.remediation > 0 },
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
      {tiles.map(({ key, value, icon: Icon, alert }) => (
        <div key={key} className={`rounded-2xl border p-4 ${alert ? 'border-amber-300 bg-amber-50' : 'border-cdc-border bg-cdc-surface'}`}>
          <span className={`w-9 h-9 rounded-xl flex items-center justify-center mb-2 ${alert ? 'bg-amber-100 text-amber-700' : 'bg-cdc-primary-soft text-cdc-primary-ink'}`}>
            <Icon className="w-4 h-4" aria-hidden />
          </span>
          <p className="text-2xl font-extrabold text-cdc-ink">{value}</p>
          <p className="text-xs text-cdc-muted">{t(`command.kpi.${key}`)}</p>
        </div>
      ))}
    </div>
  );
}
