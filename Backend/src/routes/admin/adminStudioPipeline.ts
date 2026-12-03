/**
 * Express router mounted at `/api/admin/studio-pipeline` (see server.ts).
 * Endpoints:
 *   POST /preview          { command } -> parsed plan + cost/time estimate (one AI parse call, nothing else spent)
 *   POST /jobs             { command } or { plan } -> new job, runs in the background (202)
 *   GET  /jobs             ?page=1&pageSize=20 -> recent jobs
 *   GET  /jobs/:id         job with its items
 *   POST /jobs/:id/cancel  stop before the next item
 *   GET  /gateway/stats    AI gateway queue / budget / 429 numbers per tier
 *   GET  /trends/today     latest daily trend brief + today's run status (services/trendIntel/)
 *   POST /trends/refresh   redo today's brief now, in the background (202)
 *   POST /trends/compose-command { rank, count?, format? } -> { command, notes, estimatedCost } for the command box (nothing runs)
 *   GET  /etsy/status      connected Etsy shop, auto-publish setting, callback URL to register
 *   POST /etsy/connect     -> { url } of etsy.com/oauth/connect (PKCE); the browser goes there
 *   POST /etsy/disconnect  forget the stored tokens
 *   PUT  /etsy/settings    { autoPublishOnApprove }
 *   POST /etsy/publish     { productId, rebuildEnAssets? } -> create/update the Etsy DRAFT listing in the background (202)
 *   PUT  /etsy/settings    also { alwaysUsePortal }: deliver every bundle through the download portal
 *   GET  /etsy/portal/:productId              portal page of a product (link, unlock toggle)
 *   POST /etsy/portal/:pageId/regenerate      new portal link (re-upload the Etsy draft afterwards)
 *   PUT  /etsy/portal/:pageId                 { requireOrderUnlock }
 *   GET  /etsy/listings-audit                 read-only: shop listings, files, access PDF, product link, portal state
 *   POST /etsy/listings/:listingId/access-pdf { productId?, apply?, removeFileId?, confirmActive? } dry-run unless apply
 *
 * Auth: admin session (SUPER_ADMIN / MANAGER) or the owner's CLI token —
 * middleware/studioCliAuth.ts. Logic: services/studioPipeline/.
 * Products it creates are ordinary PENDING DigitalProducts approved on
 * /admin/products.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { rateLimit } from '../../middleware/rateLimit';
import { hideMoneyFromNonSuperAdmin } from '../../middleware/moneyVisibility';
import { studioAdminOrCliAuth } from '../../middleware/studioCliAuth';
import { isAzureImageConfigured } from '../../services/ai/azureImageService';
import { getGatewayStats } from '../../services/aiGateway';
import { getDayRow, getLatestBrief, runDailyTrends, utcDay } from '../../services/trendIntel';
import { disconnectEtsy, enqueueEtsyPublish, getEtsyConnection, startEtsyConnect } from '../../services/etsy';
import { portalUrl, regenerateStudioToken } from '../../services/etsy/portal';
import { openSecret } from '../../utils/secretBox';
import { AttachError, attachAccessPdf, auditEtsyListings } from '../../services/etsy/listingsAudit';
import { cancelJob, createJob, isJobActive, parseCommand, pipelinePlanSchema, PipelinePlan } from '../../services/studioPipeline';
import { estimatePlan } from '../../services/studioPipeline/estimate';
import { composeCommandFromTrend } from '../../services/studioPipeline/compose';

const router = Router();
router.use(
  rateLimit({ windowMs: 60_000, max: 60, message: 'Too many studio pipeline requests. Try again in a minute.' }),
  studioAdminOrCliAuth,
  hideMoneyFromNonSuperAdmin
);

const commandSchema = z.object({ command: z.string().trim().min(3).max(2000) });

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message.slice(0, 300) : fallback;
}

router.post('/preview', async (req: Request, res: Response) => {
  const parsed = commandSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  try {
    const { plan, costUsd } = await parseCommand(parsed.data.command, 'interactive');
    // estimate: images, minutes and USD the run would take (shown before Run).
    res.json({ data: { plan, costUsd, estimate: estimatePlan(plan) } });
  } catch (err) {
    res.status(502).json({ message: errorMessage(err, 'Could not parse the command.') });
  }
});

router.post('/jobs', async (req: Request, res: Response) => {
  const body = z.object({ command: z.string().trim().max(2000).optional(), plan: pipelinePlanSchema.optional() }).safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ errors: body.error.errors });
  if (!body.data.plan && !body.data.command) return res.status(400).json({ message: 'Send a command or a plan.' });
  if (!isAzureImageConfigured()) return res.status(503).json({ message: 'Azure gpt-image-2 is not configured (AZURE_IMAGE_* env).' });
  let plan: PipelinePlan;
  let parseCostUsd = 0;
  if (body.data.plan) {
    plan = body.data.plan;
  } else {
    try {
      ({ plan, costUsd: parseCostUsd } = await parseCommand(body.data.command as string, 'interactive'));
    } catch (err) {
      return res.status(502).json({ message: errorMessage(err, 'Could not parse the command.') });
    }
  }
  const cli = res.locals.studioCli === true;
  const job = await createJob({
    command: body.data.command || `${plan.count} x ${plan.category}: ${plan.theme.en}`,
    plan,
    source: cli ? 'CLI' : 'ADMIN',
    userId: cli ? null : (req.user?.id ?? null),
    parseCostUsd,
  });
  res.status(202).json({ data: job });
});

router.get('/jobs', async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
  const [jobs, total] = await Promise.all([
    prisma.pipelineJob.findMany({
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { _count: { select: { items: true } } },
    }),
    prisma.pipelineJob.count(),
  ]);
  res.json({ data: jobs, meta: { total, page, pageSize } });
});

router.get('/jobs/:id', async (req: Request, res: Response) => {
  const job = await prisma.pipelineJob.findUnique({ where: { id: req.params.id }, include: { items: { orderBy: { index: 'asc' } } } });
  if (!job) return res.status(404).json({ message: 'Job not found.' });
  // Social step per platform (services/social/): the item's planner posts.
  const posts = await prisma.marketingPost.findMany({
    where: { pipelineItemId: { in: job.items.map((i) => i.id) } },
    select: { id: true, pipelineItemId: true, platform: true, mediaType: true, status: true, publishStatus: true, scheduledAt: true, permalink: true, publishError: true, caption: true, videoUrl: true },
    orderBy: { scheduledAt: 'asc' },
  });
  const items = job.items.map((i) => ({ ...i, socialPosts: posts.filter((p) => p.pipelineItemId === i.id) }));
  res.json({ data: { ...job, items, active: isJobActive(job.id) } });
});

router.post('/jobs/:id/cancel', async (req: Request, res: Response) => {
  const ok = await cancelJob(req.params.id);
  if (!ok) return res.status(409).json({ message: 'Only a queued or running job can be cancelled.' });
  res.json({ data: { id: req.params.id, status: 'CANCELLED' } });
});

router.get('/gateway/stats', (_req: Request, res: Response) => {
  res.json({ data: getGatewayStats() });
});

router.get('/trends/today', async (_req: Request, res: Response) => {
  const [today, latest] = await Promise.all([getDayRow(utcDay()), getLatestBrief()]);
  res.json({
    data: {
      today: today ? { day: today.day, status: today.status, error: today.error, sources: today.sources, updatedAt: today.updatedAt, costUsd: today.costUsd, summary: (today.brief as { summary?: string } | null)?.summary ?? null } : null,
      latest,
      sourcesConfigured: {
        store: true,
        etsy: !!process.env.ETSY_API_KEY?.trim(),
        pinterest: !!process.env.PINTEREST_ACCESS_TOKEN?.trim(),
        calendar: true,
      },
    },
  });
});

router.post('/trends/refresh', async (_req: Request, res: Response) => {
  const today = await getDayRow(utcDay());
  if (today?.status === 'RUNNING' && Date.now() - today.updatedAt.getTime() < 30 * 60_000) {
    return res.status(409).json({ message: 'Today’s brief is already being written.' });
  }
  // ~1 minute (Etsy searches + one gpt-4o call): runs after the response.
  void runDailyTrends({ trigger: 'MANUAL', force: true }).catch((err) => console.error('[trend-intel] manual refresh failed:', err));
  res.status(202).json({ data: { day: utcDay(), status: 'RUNNING' } });
});

router.post('/trends/compose-command', async (req: Request, res: Response) => {
  const parsed = z
    .object({ rank: z.number().int().min(1).max(20), count: z.number().int().min(1).max(10).optional(), format: z.string().max(40).optional() })
    .safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const latest = await getLatestBrief();
  const trend = latest?.brief.trends.find((t) => t.rank === parsed.data.rank);
  if (!trend) return res.status(404).json({ message: 'Trend not found in the latest brief.' });
  // Composes text only; the admin previews and runs it from the command box.
  const r = await composeCommandFromTrend(trend, { count: parsed.data.count ?? 3, format: parsed.data.format });
  res.json({ data: { command: r.command, notes: r.notes, estimatedCost: r.estimate, category: r.category, count: r.count, pageCount: r.pageCount ?? null, source: r.source } });
});

router.get('/etsy/status', async (_req: Request, res: Response) => {
  res.json({ data: await getEtsyConnection() });
});

router.post('/etsy/connect', async (req: Request, res: Response) => {
  try {
    res.json({ data: await startEtsyConnect(req.user?.id ?? null) });
  } catch (err) {
    res.status(400).json({ message: errorMessage(err, 'Could not start the Etsy connection.') });
  }
});

router.post('/etsy/disconnect', async (_req: Request, res: Response) => {
  await disconnectEtsy();
  res.json({ data: { connected: false } });
});

router.put('/etsy/settings', async (req: Request, res: Response) => {
  const parsed = z.object({ autoPublishOnApprove: z.boolean().optional(), alwaysUsePortal: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const updated = await prisma.etsyConnection.updateMany({ data: parsed.data });
  if (!updated.count) return res.status(409).json({ message: 'Connect the Etsy shop first.' });
  res.json({ data: await getEtsyConnection() });
});

router.post('/etsy/publish', async (req: Request, res: Response) => {
  const parsed = z.object({ productId: z.string().uuid(), rebuildEnAssets: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const [conn, product] = await Promise.all([prisma.etsyConnection.findFirst({ select: { id: true } }), prisma.digitalProduct.findUnique({ where: { id: parsed.data.productId }, select: { id: true } })]);
  if (!conn) return res.status(409).json({ message: 'Connect the Etsy shop first.' });
  if (!product) return res.status(404).json({ message: 'Product not found.' });
  // Downloads + uploads take a minute or two: runs in the background; the
  // pipeline item's Etsy step shows RUNNING / DONE (with the editor link) / FAILED.
  void enqueueEtsyPublish(product.id, { rebuildEnAssets: parsed.data.rebuildEnAssets });
  res.status(202).json({ data: { productId: product.id, status: 'RUNNING' } });
});

router.get('/etsy/portal/:productId', async (req: Request, res: Response) => {
  const page = await prisma.etsyAccessPage.findFirst({ where: { kind: 'STUDIO', studioProductId: req.params.productId } });
  if (!page) return res.json({ data: null });
  res.json({ data: { pageId: page.id, url: page.studioTokenEnc ? portalUrl(openSecret(page.studioTokenEnc)) : null, requireOrderUnlock: page.requireOrderUnlock, isActive: page.isActive } });
});

router.post('/etsy/portal/:pageId/regenerate', async (req: Request, res: Response) => {
  const page = await prisma.etsyAccessPage.findFirst({ where: { id: req.params.pageId, kind: 'STUDIO' } });
  if (!page) return res.status(404).json({ message: 'Portal page not found.' });
  res.json({ data: await regenerateStudioToken(page.id) });
});

router.put('/etsy/portal/:pageId', async (req: Request, res: Response) => {
  const parsed = z.object({ requireOrderUnlock: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const r = await prisma.etsyAccessPage.updateMany({ where: { id: req.params.pageId, kind: 'STUDIO' }, data: parsed.data });
  if (!r.count) return res.status(404).json({ message: 'Portal page not found.' });
  res.json({ data: { pageId: req.params.pageId, ...parsed.data } });
});

// "Etsy ლისტინგების შემოწმება": read-only, nothing on Etsy changes.
router.get('/etsy/listings-audit', async (_req: Request, res: Response) => {
  if (!(await prisma.etsyConnection.findFirst({ select: { id: true } }))) return res.status(409).json({ message: 'Connect the Etsy shop first.' });
  try {
    res.json({ data: await auditEtsyListings() });
  } catch (err) {
    res.status(502).json({ message: errorMessage(err, 'Could not read the Etsy listings.') });
  }
});

// "Etsy-ზე წვდომის PDF-ის მიმაგრება": dry-run unless apply === true (the UI's second click).
router.post('/etsy/listings/:listingId/access-pdf', async (req: Request, res: Response) => {
  const listingId = req.params.listingId;
  if (!/^\d{1,20}$/.test(listingId)) return res.status(400).json({ message: 'Invalid listing id.' });
  const parsed = z
    .object({ productId: z.string().uuid().optional(), apply: z.boolean().optional(), removeFileId: z.number().int().positive().optional(), confirmActive: z.boolean().optional() })
    .safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  try {
    res.json({ data: await attachAccessPdf({ listingId, ...parsed.data }) });
  } catch (err) {
    if (err instanceof AttachError) return res.status(err.status).json({ message: err.message });
    res.status(502).json({ message: errorMessage(err, 'Could not attach the access PDF.') });
  }
});

export default router;
