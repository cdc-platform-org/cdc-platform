/**
 * Product agent — runner: creates products one at a time, records each
 * attempt (and its cost) as a ProductAgentRun, and runs the daily batch.
 * Exports: enqueueRuns, runProductOnce, RunOptions, RunOutcome, runDailyBatch,
 * recoverInterruptedRuns, isAgentBusy.
 *
 * Settings/spend: ./settings.ts · categories: ./categories.ts · per-category
 * generators: ./generators/ · upload + DigitalProduct row: ./publish.ts.
 * Admin API: routes/admin/adminProductAgent.ts · schedule: server.ts.
 */
import { prisma } from '../../lib/prisma';
import { isAzureImageConfigured } from '../ai/azureImageService';
import { RunCost } from './ai';
import { QaFailedError, QaVerdict } from './qa';
import { enqueueProductVideo, isVideoEnabled, VideoUpdate } from './video/queue';
import { AGENT_CATEGORIES, AGENT_CATEGORY_KEYS, AgentCategoryKey } from './categories';
import { GENERATORS } from './generators';
import { publishDraft } from './publish';
import { getProductAgentSettings, getSpendSummary, startOfUtcDay } from './settings';
import { IdeationOptions, pickThemeContext, ThemeOverride } from './themes';
import { refreshTrendBrief } from './trends';

// One product at a time per instance: a print set holds three 2048×3072
// images plus 4800×7200 upscales in memory, and Azure image rate limits are
// per resource anyway.
let chain: Promise<void> = Promise.resolve();
let pending = 0;

export function isAgentBusy(): boolean {
  return pending > 0;
}

// Extra inputs for one run that are not stored on ProductAgentRun: a
// caller-chosen theme (studio pipeline) and a phase callback so the caller
// can show design vs store progress. Kept in memory by run id; a run that
// survives a restart is failed by recoverInterruptedRuns anyway.
export interface RunOptions {
  theme?: ThemeOverride;
  // Niche / seed / "surprise me" chosen by the admin (ideation.ts): steers which idea is drawn when no theme is given.
  ideation?: IdeationOptions;
  onPhase?: (phase: 'design' | 'store') => void | Promise<void>;
  // Generator options (e.g. coloring-book page count).
  generator?: { pageCount?: number };
  // Preview-video progress (rendered in the background after publishing).
  onVideo?: (u: VideoUpdate) => void | Promise<void>;
}
const runOptions = new Map<string, RunOptions>();
// QA verdicts of finished runs, picked up (and cleared) by runProductOnce.
const runQa = new Map<string, QaVerdict[]>();

async function executeRun(runId: string): Promise<void> {
  const run = await prisma.productAgentRun.findUnique({ where: { id: runId } });
  if (!run || run.status !== 'QUEUED') return;
  const category = run.category as AgentCategoryKey;
  const opts = runOptions.get(runId) ?? {};
  runOptions.delete(runId);
  const cost = new RunCost();
  await prisma.productAgentRun.update({ where: { id: runId }, data: { status: 'RUNNING', startedAt: new Date() } });
  try {
    const settings = await getProductAgentSettings();
    const theme = await pickThemeContext(category, opts.theme, opts.ideation);
    await prisma.productAgentRun.update({ where: { id: runId }, data: { theme: theme.theme } });
    await opts.onPhase?.('design');
    const draft = await GENERATORS[category]({ cost, quality: settings.imageQuality, theme, category, priceGel: AGENT_CATEGORIES[category].defaultPriceGel, options: opts.generator });
    await opts.onPhase?.('store');
    const productId = await publishDraft(draft);
    // $0 preview video from the finished mockups, in its own background
    // queue: never blocks the next product and never fails this one.
    if (isVideoEnabled()) void enqueueProductVideo(productId, [draft.cover, ...draft.gallery], opts.onVideo, draft.etsy ? [draft.etsy.cover, ...draft.etsy.gallery] : undefined);
    await prisma.productAgentRun.update({
      where: { id: runId },
      data: { status: 'SUCCEEDED', productId, imageCount: cost.images, estimatedCostUsd: cost.usd, finishedAt: new Date() },
    });
    console.log(`[product-agent] ${category} created ${productId} ($${cost.usd.toFixed(2)}, ${cost.images} images)`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[product-agent] ${category} run ${runId} failed ($${cost.usd.toFixed(2)} spent):`, message);
    await prisma.productAgentRun.update({
      where: { id: runId },
      // Money spent before the failure still counts toward the budget. A
      // picture that failed QA twice is QA_FAILED: nothing was published.
      data: { status: err instanceof QaFailedError ? 'QA_FAILED' : 'FAILED', error: message.slice(0, 1000), imageCount: cost.images, estimatedCostUsd: cost.usd, finishedAt: new Date() },
    });
  } finally {
    if (cost.qa.length) runQa.set(runId, cost.qa);
  }
}

function schedule(runId: string): Promise<void> {
  pending += 1;
  const p = chain.then(() => executeRun(runId)).finally(() => {
    pending -= 1;
  });
  chain = p.catch(() => undefined);
  return p;
}

// Queues one product per listed category (or `count` of one). Returns the
// run ids at once; the products are built in the background.
export async function enqueueRuns(categories: AgentCategoryKey[], trigger: 'MANUAL' | 'SCHEDULE', ideation?: IdeationOptions): Promise<string[]> {
  if (!isAzureImageConfigured()) throw new Error('Azure gpt-image-2 is not configured (AZURE_IMAGE_* env).');
  const ids: string[] = [];
  for (let i = 0; i < categories.length; i++) {
    const category = categories[i];
    const run = await prisma.productAgentRun.create({ data: { category, trigger, status: 'QUEUED' } });
    // One seed per product of a batch: the same seed twice would draw the same idea, which defeats a batch.
    if (ideation) runOptions.set(run.id, { ideation: ideation.seed !== undefined && ideation.seed !== '' ? { ...ideation, seed: `${ideation.seed}#${i}` } : ideation });
    ids.push(run.id);
    void schedule(run.id);
  }
  return ids;
}

export interface RunOutcome {
  runId: string;
  status: 'SUCCEEDED' | 'FAILED' | 'QA_FAILED';
  productId: string | null;
  costUsd: number;
  error: string | null;
  qa: QaVerdict[];
}

// Creates one product and waits for it. Goes through the same single
// chain as every other run, so it never overlaps another image job.
export async function runProductOnce(category: AgentCategoryKey, trigger: 'MANUAL' | 'PIPELINE', options: RunOptions = {}): Promise<RunOutcome> {
  if (!isAzureImageConfigured()) throw new Error('Azure gpt-image-2 is not configured (AZURE_IMAGE_* env).');
  const run = await prisma.productAgentRun.create({ data: { category, trigger, status: 'QUEUED' } });
  runOptions.set(run.id, options);
  await schedule(run.id);
  const done = await prisma.productAgentRun.findUnique({ where: { id: run.id } });
  const qa = runQa.get(run.id) ?? [];
  runQa.delete(run.id);
  return {
    runId: run.id,
    status: done?.status === 'SUCCEEDED' ? 'SUCCEEDED' : done?.status === 'QA_FAILED' ? 'QA_FAILED' : 'FAILED',
    productId: done?.productId ?? null,
    costUsd: done?.estimatedCostUsd ?? 0,
    error: done?.error ?? null,
    qa,
  };
}

// Runs left after a restart/deploy can never finish — mark them failed so
// the daily count and the admin list stay truthful.
export async function recoverInterruptedRuns(): Promise<void> {
  await prisma.productAgentRun.updateMany({
    where: { status: { in: ['QUEUED', 'RUNNING'] } },
    data: { status: 'FAILED', error: 'Interrupted by a server restart.', finishedAt: new Date() },
  });
}

// The weekly "learning" step: a category that is in use gets a new market
// brief once its latest one is a week old (trends.ts). Failure is logged and
// the batch goes on with the older brief / evergreen pool.
const BRIEF_REFRESH_MS = 7 * 86_400_000;
async function ensureFreshBrief(category: AgentCategoryKey): Promise<void> {
  const latest = await prisma.productAgentTrendBrief.findFirst({ where: { category }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  if (latest && Date.now() - latest.createdAt.getTime() < BRIEF_REFRESH_MS) return;
  try {
    await refreshTrendBrief(category);
  } catch (err) {
    console.error(`[product-agent] weekly trend brief for ${category} failed:`, err instanceof Error ? err.message : err);
  }
}

// Called hourly. From the configured hour on, tops each category up to its
// daily count (so a restart mid-batch simply continues), and stops as soon
// as this month's spend reaches the budget. Today's runs are recounted
// before every product (all statuses), so even if two App Service
// instances fire at once they see each other's rows and don't double up.
export async function runDailyBatch(): Promise<{ queued: number; reason?: string }> {
  const settings = await getProductAgentSettings();
  if (!settings.enabled) return { queued: 0, reason: 'disabled' };
  if (new Date().getUTCHours() < settings.runHourUtc) return { queued: 0, reason: 'before run hour' };
  if (isAgentBusy()) return { queued: 0, reason: 'busy' };
  let queued = 0;
  for (const category of AGENT_CATEGORY_KEYS) {
    if (settings.dailyCounts[category] > 0) await ensureFreshBrief(category);
    for (;;) {
      const doneToday = await prisma.productAgentRun.count({ where: { category, trigger: 'SCHEDULE', startedAt: { gte: startOfUtcDay() } } });
      if (doneToday >= settings.dailyCounts[category]) break;
      const spend = await getSpendSummary();
      if (spend.monthUsd >= settings.monthlyBudgetUsd) return { queued, reason: 'monthly budget reached' };
      await enqueueRuns([category], 'SCHEDULE');
      queued += 1;
      // Wait for this product before the next one, so the budget check
      // above sees the real cost of everything already made.
      await chain;
    }
  }
  return { queued };
}
