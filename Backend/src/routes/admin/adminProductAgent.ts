/**
 * Express router mounted at `/api/admin/product-agent` (see server.ts).
 * Endpoints:
 *   GET    /                 settings, spend, categories, recent runs, agent products
 *   PUT    /settings         on/off, daily counts, quality, budget, run hour
 *   POST   /run              create products now ({ categories: [...] } one each, or { niche, count?, seed?, surprise? })
 *   POST   /trends/refresh   write a fresh market brief now ({ categories?: [...] }, default all)
 *   DELETE /products/:id     delete an agent-made product that nobody bought ({ reason? })
 *
 * Approve / reject / edit of the products themselves stays on
 * /api/admin/products (adminProducts.ts) — the agent's rows are ordinary
 * PENDING DigitalProducts with createdByAgent = true.
 * Logic: services/productAgent/.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { hideMoneyFromNonSuperAdmin } from '../../middleware/moneyVisibility';
import { AGENT_CATEGORIES, AGENT_CATEGORY_KEYS, isAgentCategoryKey } from '../../services/productAgent/categories';
import { findNiche, NICHES, pickRotatingNiche, seededRng } from '../../services/productAgent/ideation';
import { getProductAgentSettings, getSpendSummary, settingsUpdateSchema, updateProductAgentSettings } from '../../services/productAgent/settings';
import { enqueueRuns, isAgentBusy } from '../../services/productAgent';
import { isAzureImageConfigured } from '../../services/ai/azureImageService';
import { latestTrendBriefs, refreshAllTrendBriefs } from '../../services/productAgent/trends';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin);

router.get('/', async (_req: Request, res: Response) => {
  const [settings, spend, runs, products, trendBriefs] = await Promise.all([
    getProductAgentSettings(),
    getSpendSummary(),
    prisma.productAgentRun.findMany({ orderBy: { startedAt: 'desc' }, take: 60 }),
    prisma.digitalProduct.findMany({
      where: { createdByAgent: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, title: true, titleEn: true, category: true, status: true, imageUrl: true, price: true, createdAt: true, salesCount: true },
    }),
    latestTrendBriefs(),
  ]);
  res.json({
    data: {
      settings,
      spend,
      busy: isAgentBusy(),
      configured: isAzureImageConfigured(),
      categories: AGENT_CATEGORY_KEYS.map((key) => ({ key, ...AGENT_CATEGORIES[key] })),
      // Markets the admin can steer a run into (ideation.ts).
      niches: NICHES.map(({ key, labelEn, labelKa, category }) => ({ key, labelEn, labelKa, category })),
      runs,
      products,
      trendBriefs,
    },
  });
});

router.put('/settings', async (req: Request, res: Response) => {
  const parsed = settingsUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  res.json({ data: await updateProductAgentSettings(parsed.data) });
});

// Body: { categories?, niche?, count?, seed?, surprise? } — a niche picks its category (count products, 1–10); seed / surprise
// widen the idea (a reproducible "fresh angle"); each product of the batch draws its own idea, checked against the earlier ones.
const runSchema = z.object({
  categories: z.array(z.string()).max(AGENT_CATEGORY_KEYS.length).optional(),
  niche: z.string().max(60).optional(),
  count: z.number().int().min(1).max(10).optional(),
  seed: z.union([z.string().max(60), z.number()]).optional(),
  surprise: z.boolean().optional(),
});

router.post('/run', async (req: Request, res: Response) => {
  const parsed = runSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { niche: nicheKey, count = 1, seed, surprise } = parsed.data;
  // niche "auto": every product goes to the market used least recently, so a batch walks across different niches.
  if (nicheKey === 'auto') {
    try {
      const recent = (await prisma.productAgentRun.findMany({ orderBy: { startedAt: 'desc' }, take: 40, select: { category: true } })).map((r) => r.category);
      const rng = seededRng(seed);
      const runIds: string[] = [];
      for (let i = 0; i < count; i++) {
        const n = pickRotatingNiche(recent, rng);
        recent.unshift(n.category);
        runIds.push(...(await enqueueRuns([n.category], 'MANUAL', { niche: n.key, seed: seed !== undefined ? `${seed}@${i}` : undefined, surprise })));
      }
      return res.status(202).json({ data: { runIds } });
    } catch (err) {
      return res.status(503).json({ message: err instanceof Error ? err.message : 'Agent unavailable.' });
    }
  }
  const niche = findNiche(nicheKey);
  if (nicheKey && !niche) return res.status(400).json({ message: 'Unknown niche.' });
  let categories = [...new Set(parsed.data.categories ?? [])].filter(isAgentCategoryKey);
  if (niche) categories = Array.from({ length: count }, () => niche.category);
  if (!categories.length) return res.status(400).json({ message: 'Unknown category.' });
  try {
    const runIds = await enqueueRuns(categories, 'MANUAL', niche || seed !== undefined || surprise ? { niche: niche?.key, seed, surprise } : undefined);
    res.status(202).json({ data: { runIds } });
  } catch (err) {
    res.status(503).json({ message: err instanceof Error ? err.message : 'Agent unavailable.' });
  }
});

// Takes ~15 s per category, so it runs in the background (a full-category
// refresh would outlive App Service's request timeout); new briefs show up
// on the next page load. Failures are logged by refreshAllTrendBriefs.
router.post('/trends/refresh', async (req: Request, res: Response) => {
  const parsed = z.object({ categories: z.array(z.string()).optional() }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const categories = (parsed.data.categories ?? AGENT_CATEGORY_KEYS).filter(isAgentCategoryKey);
  void refreshAllTrendBriefs(categories);
  res.status(202).json({ data: { categories } });
});

router.delete('/products/:id', async (req: Request, res: Response) => {
  const product = await prisma.digitalProduct.findUnique({
    where: { id: req.params.id },
    select: { id: true, createdByAgent: true, _count: { select: { purchases: true } } },
  });
  if (!product || !product.createdByAgent) return res.status(404).json({ message: 'Agent product not found.' });
  // A bought product must stay so the buyer keeps their download.
  if (product._count.purchases > 0) return res.status(409).json({ message: 'This product has purchases — reject/unpublish it instead of deleting.' });
  // The admin's reason is kept on the run so the agent learns from it
  // (trends.ts reads it as a DELETED outcome) after the product is gone.
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
  await prisma.productAgentRun.updateMany({ where: { productId: product.id }, data: { error: `Deleted by admin${reason ? `: ${reason}` : ''}` } });
  await prisma.digitalProduct.delete({ where: { id: product.id } });
  res.json({ data: { id: product.id } });
});

export default router;
