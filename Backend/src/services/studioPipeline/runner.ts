/**
 * Studio pipeline — jobs: create, run item by item, cancel, resume after a
 * restart, and the final report.
 * Exports: createJob, startJob, cancelJob, resumePipelineJobs, buildReport,
 * PipelineReport, isJobActive.
 *
 * Each item = one product made by the product agent (runProductOnce: design
 * via the category generator, then the CDC store step = publishDraft, which
 * saves a PENDING product for admin approval). Etsy and social steps are
 * NOT_ENABLED until stages 3–4. Jobs run one at a time per server instance
 * and every product goes through the agent's single chain, so two image
 * jobs never run in parallel. The agent's monthly budget is checked before
 * every item. Plan parsing: ./plan.ts · admin API: routes/admin/adminStudioPipeline.ts.
 */
import { Prisma, PipelineItem, PipelineJobSource } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { runProductOnce } from '../productAgent';
import type { QaVerdict } from '../productAgent/qa';
import { AgentCategoryKey } from '../productAgent/categories';
import { getProductAgentSettings, getSpendSummary } from '../productAgent/settings';
import { PipelinePlan } from './plan';

const SITE_URL = (process.env.FRONTEND_URL || 'https://cdc.org.ge').replace(/\/+$/, '');

type StepDetails = { startedAt?: string; finishedAt?: string; error?: string };
// qa: every vision/edge QA verdict of the item's run (ai.ts / qa.ts).
type Steps = { design?: StepDetails; store?: StepDetails; qa?: QaVerdict[] };

let jobChain: Promise<void> = Promise.resolve();
const activeJobs = new Set<string>();

export function isJobActive(jobId: string): boolean {
  return activeJobs.has(jobId);
}

export async function createJob(input: { command: string; plan: PipelinePlan; source: PipelineJobSource; userId: string | null; parseCostUsd?: number }) {
  const { plan } = input;
  const job = await prisma.pipelineJob.create({
    data: {
      command: input.command.slice(0, 2000),
      plan: plan as unknown as Prisma.InputJsonValue,
      source: input.source,
      createdById: input.userId,
      costUsd: input.parseCostUsd ?? 0,
      items: {
        create: Array.from({ length: plan.count }, (_, index) => ({ index, category: plan.category, theme: plan.theme.en })),
      },
    },
    include: { items: { orderBy: { index: 'asc' } } },
  });
  startJob(job.id);
  return job;
}

/** Queues a job on this instance's job chain (no-op if already queued). */
export function startJob(jobId: string): void {
  if (activeJobs.has(jobId)) return;
  activeJobs.add(jobId);
  jobChain = jobChain
    .then(() => runJob(jobId))
    .catch((err) => console.error(`[studio-pipeline] job ${jobId} crashed:`, err instanceof Error ? err.message : err))
    .finally(() => activeJobs.delete(jobId));
}

function styleNotes(plan: PipelinePlan, index: number): string {
  return [
    `Part of one themed collection: "${plan.theme.en}". This is product ${index + 1} of ${plan.count} — make it clearly different from the others in subject and composition.`,
    plan.notes ? `Admin notes: ${plan.notes}` : '',
    plan.trend ? `Trend style "${plan.trend.styleName}" (today's brief); top sellers: ${plan.trend.bestsellerStructure}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

async function setItem(id: string, data: Prisma.PipelineItemUpdateInput): Promise<void> {
  await prisma.pipelineItem.update({ where: { id }, data });
}

async function jobStatus(jobId: string) {
  return (await prisma.pipelineJob.findUnique({ where: { id: jobId }, select: { status: true } }))?.status;
}

async function runItem(jobId: string, item: PipelineItem, plan: PipelinePlan): Promise<void> {
  const steps: Steps = {};
  const now = () => new Date().toISOString();
  let phase: 'design' | 'store' | null = null;
  await setItem(item.id, { status: 'RUNNING', designStatus: 'PENDING', storeStatus: 'PENDING', steps: {} });
  try {
    const outcome = await runProductOnce(item.category as AgentCategoryKey, 'PIPELINE', {
      theme: { theme: item.theme, styleNotes: styleNotes(plan, item.index) },
      generator: { pageCount: plan.pageCount },
      onVideo: async (u) => {
        await setItem(item.id, {
          videoStatus: u.status,
          ...(u.squareUrl ? { videoSquareUrl: u.squareUrl } : {}),
          ...(u.portraitUrl ? { videoPortraitUrl: u.portraitUrl } : {}),
          ...(u.error ? { videoError: u.error } : {}),
        }).catch((err) => console.error('[studio-pipeline] video status update failed:', err instanceof Error ? err.message : err));
      },
      onPhase: async (p) => {
        if (p === 'design') {
          steps.design = { startedAt: now() };
          await setItem(item.id, { designStatus: 'RUNNING', steps: steps as Prisma.InputJsonValue });
        } else {
          steps.design = { ...steps.design, finishedAt: now() };
          steps.store = { startedAt: now() };
          await setItem(item.id, { designStatus: 'DONE', storeStatus: 'RUNNING', steps: steps as Prisma.InputJsonValue });
        }
        phase = p;
      },
    });
    await prisma.pipelineJob.update({ where: { id: jobId }, data: { costUsd: { increment: outcome.costUsd } } });
    if (outcome.qa.length) steps.qa = outcome.qa;
    if (outcome.status === 'QA_FAILED') {
      // Failed QA twice: nothing was published; the reasons stay on the item.
      steps.design = { ...steps.design, finishedAt: now(), error: outcome.error ?? 'Failed quality check.' };
      await setItem(item.id, {
        status: 'QA_FAILED',
        designStatus: 'FAILED',
        storeStatus: 'SKIPPED',
        productAgentRunId: outcome.runId,
        costUsd: outcome.costUsd,
        steps: steps as Prisma.InputJsonValue,
      });
      return;
    }
    if (outcome.status === 'SUCCEEDED' && outcome.productId) {
      steps.store = { ...steps.store, finishedAt: now() };
      await setItem(item.id, {
        status: 'WAITING_APPROVAL',
        designStatus: 'DONE',
        storeStatus: 'DONE',
        // videoStatus is not touched here: the background video queue
        // reports RUNNING / DONE / FAILED through onVideo.
        productId: outcome.productId,
        productAgentRunId: outcome.runId,
        costUsd: outcome.costUsd,
        steps: steps as Prisma.InputJsonValue,
      });
      return;
    }
    await failItem(item.id, steps, phase, outcome.error ?? 'The product agent run failed.', { productAgentRunId: outcome.runId, costUsd: outcome.costUsd });
  } catch (err) {
    await failItem(item.id, steps, phase, err instanceof Error ? err.message : String(err), {});
  }
}

async function failItem(id: string, steps: Steps, phase: 'design' | 'store' | null, error: string, extra: Prisma.PipelineItemUpdateInput): Promise<void> {
  const failed = phase ?? 'design';
  steps[failed] = { ...steps[failed], finishedAt: new Date().toISOString(), error: error.slice(0, 1000) };
  await setItem(id, {
    ...extra,
    status: 'FAILED',
    designStatus: failed === 'design' ? 'FAILED' : 'DONE',
    storeStatus: failed === 'store' ? 'FAILED' : 'SKIPPED',
    steps: steps as Prisma.InputJsonValue,
  });
}

async function runJob(jobId: string): Promise<void> {
  const job = await prisma.pipelineJob.findUnique({ where: { id: jobId } });
  if (!job || (job.status !== 'QUEUED' && job.status !== 'RUNNING')) return;
  const plan = job.plan as unknown as PipelinePlan;
  await prisma.pipelineJob.update({ where: { id: jobId }, data: { status: 'RUNNING', startedAt: job.startedAt ?? new Date() } });
  const itemIds = (await prisma.pipelineItem.findMany({ where: { jobId }, orderBy: { index: 'asc' }, select: { id: true } })).map((i) => i.id);
  let stoppedReason: string | undefined;

  for (const id of itemIds) {
    // Re-read: a cancel may have changed the job or this item meanwhile.
    if ((await jobStatus(jobId)) === 'CANCELLED') break;
    const item = await prisma.pipelineItem.findUnique({ where: { id } });
    if (!item || item.status !== 'QUEUED') continue; // finished items are never redone
    const [settings, spend] = await Promise.all([getProductAgentSettings(), getSpendSummary()]);
    if (spend.monthUsd >= settings.monthlyBudgetUsd) {
      stoppedReason = `Monthly product agent budget reached ($${spend.monthUsd.toFixed(2)} of $${settings.monthlyBudgetUsd}).`;
      await prisma.pipelineItem.updateMany({
        where: { jobId, status: 'QUEUED' },
        data: { status: 'FAILED', designStatus: 'SKIPPED', storeStatus: 'SKIPPED', steps: { design: { error: stoppedReason } } },
      });
      break;
    }
    await runItem(jobId, item, plan);
  }
  await finishJob(jobId, stoppedReason);
}

export interface PipelineReport {
  total: number;
  created: number;
  failed: number;
  qaFailed: number;
  cancelled: number;
  totalCostUsd: number;
  stoppedReason?: string;
  products: { index: number; productId: string; adminUrl: string }[];
  failures: { index: number; error: string }[];
}

export function buildReport(items: PipelineItem[], jobCostUsd: number, stoppedReason?: string): PipelineReport {
  const errorOf = (i: PipelineItem) => {
    const s = (i.steps ?? {}) as Steps;
    return s.store?.error || s.design?.error || 'Failed.';
  };
  return {
    total: items.length,
    created: items.filter((i) => i.productId).length,
    failed: items.filter((i) => i.status === 'FAILED' || i.status === 'QA_FAILED').length,
    qaFailed: items.filter((i) => i.status === 'QA_FAILED').length,
    cancelled: items.filter((i) => i.status === 'CANCELLED').length,
    totalCostUsd: Math.round(jobCostUsd * 100) / 100,
    ...(stoppedReason ? { stoppedReason } : {}),
    products: items
      .filter((i) => i.productId)
      .map((i) => ({ index: i.index, productId: i.productId as string, adminUrl: `${SITE_URL}/admin/products` })),
    failures: items.filter((i) => i.status === 'FAILED' || i.status === 'QA_FAILED').map((i) => ({ index: i.index, error: errorOf(i) })),
  };
}

async function finishJob(jobId: string, stoppedReason?: string): Promise<void> {
  const job = await prisma.pipelineJob.findUnique({ where: { id: jobId }, include: { items: { orderBy: { index: 'asc' } } } });
  if (!job) return;
  const report = buildReport(job.items, job.costUsd, stoppedReason);
  const status =
    job.status === 'CANCELLED' ? 'CANCELLED' : report.created > 0 ? 'WAITING_APPROVAL' : report.failed === report.total ? 'FAILED' : 'DONE';
  await prisma.pipelineJob.update({
    where: { id: jobId },
    data: {
      status,
      report: report as unknown as Prisma.InputJsonValue,
      error: status === 'FAILED' ? (stoppedReason ?? report.failures[0]?.error ?? 'All items failed.').slice(0, 1000) : null,
      finishedAt: new Date(),
    },
  });
  console.log(`[studio-pipeline] job ${jobId} ${status}: ${report.created}/${report.total} products, $${report.totalCostUsd}`);
}

/**
 * Stops a job before its next item (the item already running finishes,
 * since an image call cannot be taken back). Returns false when the job is
 * not running or queued.
 */
export async function cancelJob(jobId: string): Promise<boolean> {
  const res = await prisma.pipelineJob.updateMany({ where: { id: jobId, status: { in: ['QUEUED', 'RUNNING'] } }, data: { status: 'CANCELLED' } });
  if (res.count === 0) return false;
  await prisma.pipelineItem.updateMany({ where: { jobId, status: 'QUEUED' }, data: { status: 'CANCELLED', designStatus: 'SKIPPED', storeStatus: 'SKIPPED' } });
  // A job that has not reached the runner yet gets its report now; a
  // running one is finished by the runner after its current item.
  if (!activeJobs.has(jobId)) await finishJob(jobId, 'Cancelled by admin.');
  return true;
}

/**
 * Server start: picks up QUEUED/RUNNING jobs from their first unfinished
 * item. An item caught mid-run is kept if its product was already saved,
 * otherwise it is queued again (its agent run was failed by
 * recoverInterruptedRuns, so nothing is left half-made).
 */
export async function resumePipelineJobs(): Promise<number> {
  const jobs = await prisma.pipelineJob.findMany({ where: { status: { in: ['QUEUED', 'RUNNING'] } }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  for (const { id } of jobs) {
    await prisma.pipelineItem.updateMany({
      where: { jobId: id, status: 'RUNNING', productId: { not: null } },
      data: { status: 'WAITING_APPROVAL', designStatus: 'DONE', storeStatus: 'DONE' },
    });
    await prisma.pipelineItem.updateMany({
      where: { jobId: id, status: 'RUNNING', productId: null },
      data: { status: 'QUEUED', designStatus: 'PENDING', storeStatus: 'PENDING', steps: {} },
    });
    startJob(id);
  }
  // Preview videos live in an in-memory queue: any left unfinished by the
  // restart are reported as failed (the product itself is fine).
  await prisma.pipelineItem.updateMany({ where: { videoStatus: { in: ['PENDING', 'RUNNING'] } }, data: { videoStatus: 'FAILED', videoError: 'Interrupted by a server restart.' } });
  if (jobs.length) console.log(`[studio-pipeline] resumed ${jobs.length} job(s) after restart`);
  return jobs.length;
}
