// Book Studio console shell: the tab bar and data loading. Live: Projects, Bible and Manuscript (Phase A1), Exports (KDP calculator)
// and Costs; every other tab is a labelled placeholder for the phase that builds it (plan §9B.2).
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { BookOpen } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getOverview, StudioModuleKey, StudioOverview } from '../../services/bookStudioService';
import { copyFor } from './copy';
import ProjectsTab from './ProjectsTab';
import CostsTab from './CostsTab';
import KdpCalculatorCard from './KdpCalculatorCard';
import BibleTab from './BibleTab';
import ManuscriptTab from './ManuscriptTab';
import { engineCopy } from './engineCopy';

type TabKey = 'projects' | 'research' | 'bible' | 'manuscript' | 'illustrations' | 'exports' | 'marketing' | 'audio' | 'film' | 'costs';
const TABS: TabKey[] = ['projects', 'research', 'bible', 'manuscript', 'illustrations', 'exports', 'marketing', 'audio', 'film', 'costs'];
// Which phase/module builds each placeholder tab.
const PLACEHOLDER: Partial<Record<TabKey, { phase: string; module: StudioModuleKey }>> = {
  research: { phase: 'A', module: 'book-engine' },
  illustrations: { phase: 'A', module: 'book-engine' },
  marketing: { phase: 'B', module: 'marketing' },
  audio: { phase: 'C', module: 'audio' },
  film: { phase: 'D', module: 'film' },
};

export default function BookStudioConsole() {
  const { locale } = useRouter();
  const { user } = useAuth();
  const copy = copyFor(locale);
  const [tab, setTab] = useState<TabKey>('projects');
  const [overview, setOverview] = useState<StudioOverview | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      setOverview(await getOverview());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const placeholder = PLACEHOLDER[tab];
  const ec = engineCopy(locale);
  const [projectId, setProjectId] = useState('');
  const project = overview?.projects.find((p) => p.id === projectId) ?? overview?.projects[0];
  return (
    <div className="mx-auto max-w-6xl space-y-5 sm:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900"><BookOpen className="h-6 w-6 text-indigo-600" />{copy.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-gray-500">{copy.subtitle}</p>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${tab === key ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-gray-300 text-gray-600 hover:text-gray-900'}`}>
            {copy.tabs[key]}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{copy.loadFailed}</p>}
      {!overview && !error && <p className="text-sm text-gray-500">{copy.loading}</p>}
      {overview && tab === 'projects' && <ProjectsTab copy={copy} overview={overview} onChanged={load} />}
      {overview && (tab === 'bible' || tab === 'manuscript') && (
        !project ? <p className="text-sm text-gray-500">{ec.noProjects}</p> : (
          <div className="space-y-4">
            <label className="block text-sm text-gray-600">{ec.pickProject}
              <select value={project.id} onChange={(e) => setProjectId(e.target.value)} className="ml-2 rounded border border-gray-300 px-2 py-1">
                {overview.projects.map((p) => <option key={p.id} value={p.id}>{p.title} ({p.language})</option>)}
              </select>
            </label>
            {tab === 'bible' ? <BibleTab key={project.id} c={ec} project={project} /> : <ManuscriptTab key={project.id} c={ec} project={project} />}
          </div>
        )
      )}
      {overview && tab === 'exports' && <KdpCalculatorCard copy={copy} />}
      {overview && tab === 'costs' && <CostsTab key={JSON.stringify(overview.settings)} copy={copy} overview={overview} locale={locale} canEdit={user?.adminRole === 'SUPER_ADMIN'} onChanged={load} />}
      {overview && placeholder && (
        <div className="max-w-2xl rounded-xl border border-dashed border-gray-300 bg-gray-50 p-5 text-sm text-gray-600">
          <p>{copy.comingIn(placeholder.phase, copy.tabs[tab])}</p>
          <p className="mt-2 text-xs text-gray-500">{overview.settings.modules[placeholder.module].enabled ? copy.moduleOn : copy.moduleOff}</p>
        </div>
      )}
    </div>
  );
}
