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

export default function CommandCenter({ onNewCourse, onTeacherAccess }: { onNewCourse: () => void; onTeacherAccess?: (allowed: boolean) => void }) {
  const { t } = useTranslation('courseMentor');
  const router = useRouter();
  const data = useMentorCommandData();
  const [tab, setTab] = useState<TabKey>('courses');
  const tabs: readonly TabKey[] = data.teacherAccess ? TABS : ['learning'];

  useEffect(() => {
    if (!data.loading) onTeacherAccess?.(data.teacherAccess);
  }, [data.loading, data.teacherAccess, onTeacherAccess]);

  // ?tab=learning deep-links (the /dashboard widget uses it for the student workspace).
  useEffect(() => {
    const q = router.query.tab;
    if (typeof q === 'string' && (TABS as readonly string[]).includes(q)) setTab(q as TabKey);
  }, [router.query.tab]);
  // Without a teacher seat only the student tab is meaningful.
  const activeTab: TabKey = tabs.includes(tab) ? tab : 'learning';

  if (data.loading) return <Loader2 className="w-6 h-6 animate-spin text-cdc-muted" aria-label={t('loading')} />;

  return (
    <div>
      {data.teacherAccess && <KpiBar kpi={data.kpi} />}
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-cdc-border mb-5">
        {tabs.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={activeTab === k} onClick={() => setTab(k)}
            className={`whitespace-nowrap px-4 py-2.5 text-sm font-bold bg-transparent border-0 border-b-2 cursor-pointer ${activeTab === k ? 'border-cdc-primary text-cdc-primary' : 'border-transparent text-cdc-muted hover:text-cdc-ink'}`}>
            {t(`command.tabs.${k}`)}
          </button>
        ))}
      </div>
      {activeTab === 'courses' && <CoursesGroupsTab courses={data.teacherCourses} onChanged={data.reload} onNewCourse={onNewCourse} />}
      {activeTab === 'roster' && <RosterTab courses={data.teacherCourses} />}
      {activeTab === 'weak' && <WeakTopicsTab courses={data.teacherCourses} onChanged={data.reload} />}
      {activeTab === 'learning' && <MyLearningTab courses={data.studentCourses} />}
    </div>
  );
}
