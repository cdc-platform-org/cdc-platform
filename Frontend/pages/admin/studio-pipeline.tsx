// /admin/studio-pipeline — one command ("შექმენი 5 ზამთრის პრინტი") becomes
// a job of N products made by the AI product agent and saved for approval.
// Stage 1: Design + CDC store; Etsy and Social steps show "not enabled yet".
// UI pieces: src/components/admin/studioPipeline/; API:
// src/services/adminStudioPipelineService.ts; backend:
// Backend/src/services/studioPipeline/ and services/aiGateway/.
import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import { ListChecks, TrendingUp, Workflow } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import CommandCard from '../../src/components/admin/studioPipeline/CommandCard';
import JobDetail from '../../src/components/admin/studioPipeline/JobDetail';
import GatewayPanel from '../../src/components/admin/studioPipeline/GatewayPanel';
import TrendsPanel from '../../src/components/admin/studioPipeline/TrendsPanel';
import EtsyConnectCard from '../../src/components/admin/studioPipeline/EtsyConnectCard';
import EtsyListingsAudit from '../../src/components/admin/studioPipeline/EtsyListingsAudit';
import { isJobActive, JobStatusChip } from '../../src/components/admin/studioPipeline/StatusChip';
import { useCanSeeMoney } from '../../src/components/admin/useCanSeeMoney';
import { adminLocale, at, atf } from '../../src/i18n/admin';
import { AgentCategory, getProductAgentOverview } from '../../src/services/adminProductAgentService';
import {
  GatewayTierStats,
  PipelineJob,
  PipelinePlan,
  PlanEstimate,
  cancelPipelineJob,
  createPipelineJob,
  getGatewayStats,
  getPipelineJob,
  listPipelineJobs,
  previewCommand,
} from '../../src/services/adminStudioPipelineService';

const POLL_MS = 5_000;

function errorText(err: unknown, fallback: string): string {
  const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
  return message || fallback;
}

function StudioPipelineAdmin() {
  const canSeeMoney = useCanSeeMoney();
  const [categories, setCategories] = useState<AgentCategory[]>([]);
  const [jobs, setJobs] = useState<PipelineJob[]>([]);
  const [selected, setSelected] = useState<PipelineJob | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [gateway, setGateway] = useState<GatewayTierStats[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<'pipeline' | 'trends'>('pipeline');
  const [seed, setSeed] = useState<{ command: string; notes: string[]; nonce: number } | null>(null);

  const loadList = useCallback(async () => {
    try {
      const [{ jobs: list }, stats] = await Promise.all([listPipelineJobs(), getGatewayStats()]);
      setJobs(list);
      setGateway(stats);
      setSelectedId((cur) => cur ?? list[0]?.id ?? null);
      setError(null);
    } catch (err) {
      setError(errorText(err, at('Could not load the data.')));
    } finally {
      setLoaded(true);
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    try {
      setSelected(await getPipelineJob(id));
    } catch (err) {
      setError(errorText(err, at('Could not load the job.')));
    }
  }, []);

  useEffect(() => {
    loadList();
    getProductAgentOverview()
      .then((o) => setCategories(o.categories))
      .catch(() => undefined);
  }, [loadList]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  // Poll every 5 s while any job is queued or running.
  const active = jobs.some((j) => isJobActive(j.status)) || (!!selected && isJobActive(selected.status));
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => {
      loadList();
      if (selectedId) loadDetail(selectedId);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [active, selectedId, loadList, loadDetail]);

  const preview = async (command: string): Promise<{ plan: PipelinePlan; estimate?: PlanEstimate }> => {
    setError(null);
    try {
      return await previewCommand(command);
    } catch (err) {
      setError(errorText(err, at('Could not understand the command.')));
      throw err;
    }
  };

  const run = async (command: string, plan: PipelinePlan) => {
    try {
      const job = await createPipelineJob(command, plan);
      setNotice(atf('Job started: {0} products. Each takes 2–10 minutes; this page updates by itself.', plan.count));
      setSelectedId(job.id);
      await loadList();
      await loadDetail(job.id);
    } catch (err) {
      setError(errorText(err, at('Could not start the job.')));
      throw err;
    }
  };

  const cancel = async (id: string) => {
    if (!window.confirm(at('Stop this job before its next product? The product being made now will still finish.'))) return;
    try {
      await cancelPipelineJob(id);
      await loadList();
      await loadDetail(id);
    } catch (err) {
      setError(errorText(err, at('Could not cancel the job.')));
    }
  };

  return (
    <>
      <Head>
        <title>{at('Studio Pipeline | Admin')}</title>
      </Head>
      <div className="sm:p-6 max-w-6xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Workflow className="w-6 h-6 text-indigo-600" /> Studio Pipeline
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {at('Write what to make. The AI product agent creates each product and saves it for your approval. Etsy and social steps come later.')}
          </p>
        </div>

        <div className="flex gap-1 border-b border-gray-200" role="tablist">
          {(
            [
              ['pipeline', at('Pipeline'), ListChecks],
              ['trends', at('Trends today'), TrendingUp],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm -mb-px border-b-2 ${
                tab === key ? 'border-indigo-600 text-indigo-700 font-medium' : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>

        {tab === 'trends' && (
          <TrendsPanel
            onComposed={(c) => {
              // Fill the command box on the pipeline tab; the admin previews and runs it.
              setSeed({ command: c.command, notes: c.notes, nonce: Date.now() });
              setTab('pipeline');
            }}
          />
        )}
        {tab === 'pipeline' && (
          <>
            {error && <p className="text-sm text-red-600">{error}</p>}
            {notice && <p className="text-sm text-emerald-700">{notice}</p>}

            <EtsyConnectCard />
            <EtsyListingsAudit />

            <CommandCard categories={categories} onPreview={preview} onRun={run} seed={seed} />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <section className="space-y-2 lg:col-span-1">
                <h2 className="text-lg font-semibold text-gray-900">{at('Jobs')}</h2>
                {!loaded && <p className="text-sm text-gray-400">{at('Loading…')}</p>}
                {loaded && !jobs.length && <p className="text-sm text-gray-500">{at('No jobs yet.')}</p>}
                <ul className="space-y-2">
                  {jobs.map((j) => (
                    <li key={j.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(j.id)}
                        className={`w-full text-left rounded-lg border px-3 py-2 transition ${
                          j.id === selectedId ? 'border-indigo-300 bg-indigo-50/60' : 'border-gray-200 bg-white hover:bg-gray-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <JobStatusChip status={j.status} />
                          <span className="text-[11px] text-gray-400">{new Date(j.createdAt).toLocaleString(adminLocale())}</span>
                        </div>
                        <div className="mt-1 text-sm text-gray-800 line-clamp-2">{j.plan?.theme?.ka || j.command}</div>
                        <div className="text-[11px] text-gray-500">{atf('{0} products', j._count?.items ?? j.plan?.count ?? 0)}</div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
              <div className="lg:col-span-2">{selected && <JobDetail job={selected} canSeeMoney={canSeeMoney} onCancel={cancel} />}</div>
            </div>

            {gateway.length > 0 && <GatewayPanel stats={gateway} />}
          </>
        )}
      </div>
    </>
  );
}

export default function AdminStudioPipelinePage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>
        <StudioPipelineAdmin />
      </AdminLayout>
    </AdminGuard>
  );
}
