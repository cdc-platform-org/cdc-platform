/**
 * Mentor command centre shell: KPI strip + tabs (courses & groups, roster,
 * weak topics, my learning). Owns the data hook; tabs are presentational.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Loader2 } from 'lucide-react';
import KpiBar from './KpiBar';
import CoursesGroupsTab from './CoursesGroupsTab';
import RosterTab from './RosterTab';
import WeakTopicsTab from './WeakTopicsTab';
import MyLearningTab from './MyLearningTab';
import { useMentorCommandData } from './useMentorCommandData';

const TABS = ['courses', 'roster', 'weak', 'learning'] as const;
type TabKey = typeof TABS[number];

export default function CommandCenter({ onNewCourse }: { onNewCourse: () => void }) {
  const { t } = useTranslation('courseMentor');
  const router = useRouter();
  const data = useMentorCommandData();
  const [tab, setTab] = useState<TabKey>('courses');

  // ?tab=learning deep-links (the /dashboard widget uses it for the student workspace).
  useEffect(() => {
    const q = router.query.tab;
    if (typeof q === 'string' && (TABS as readonly string[]).includes(q)) setTab(q as TabKey);
  }, [router.query.tab]);

  if (data.loading) return <Loader2 className="w-6 h-6 animate-spin text-cdc-muted" aria-label={t('loading')} />;

  return (
    <div>
      <KpiBar kpi={data.kpi} />
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-cdc-border mb-5">
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`whitespace-nowrap px-4 py-2.5 text-sm font-bold bg-transparent border-0 border-b-2 cursor-pointer ${tab === k ? 'border-cdc-primary text-cdc-primary' : 'border-transparent text-cdc-muted hover:text-cdc-ink'}`}>
            {t(`command.tabs.${k}`)}
          </button>
        ))}
      </div>
      {tab === 'courses' && <CoursesGroupsTab courses={data.teacherCourses} onChanged={data.reload} onNewCourse={onNewCourse} />}
      {tab === 'roster' && <RosterTab courses={data.teacherCourses} />}
      {tab === 'weak' && <WeakTopicsTab courses={data.teacherCourses} onChanged={data.reload} />}
      {tab === 'learning' && <MyLearningTab courses={data.studentCourses} />}
    </div>
  );
}
