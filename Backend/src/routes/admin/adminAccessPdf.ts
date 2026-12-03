/**
 * Express router mounted at `/api/admin/access-pdf` (see server.ts) — admin
 * "წვდომის PDF-ის გენერატორი": download-access PDF + portal link for a store
 * product on any marketplace. Logic: services/etsy/platformAccess.ts.
 * Endpoints:
 *   GET  /products?q=            store products for the picker (id, title)
 *   GET  /pages?productId=       the product's access pages (platform, link, unlock, downloads)
 *   POST /generate               { productId, platform, platformName?, thankYouLine?, requireOrderUnlock? } -> page
 *   GET  /pages/:id/pdf          CDC_Studio_Download_Access.pdf (attachment)
 *   PUT  /pages/:id              { requireOrderUnlock?, isActive?, thankYouLine? }
 *   POST /pages/:id/regenerate   new link (old one stops working)
 * Auth: SUPER_ADMIN / MANAGER (same as the Digital Store admin).
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { ACCESS_PDF_NAME } from '../../services/etsy/accessPdf';
import { buildPlatformPdf, ensurePlatformPage, listPlatformPages, PLATFORM_KEYS, PlatformError, regeneratePlatformToken, updatePlatformPage } from '../../services/etsy/platformAccess';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

function fail(res: Response, err: unknown, fallback: string) {
  if (err instanceof PlatformError) return res.status(err.status).json({ message: err.message });
  console.error('[access-pdf]', err instanceof Error ? err.message : err);
  return res.status(500).json({ message: fallback });
}

router.get('/products', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const rows = await prisma.digitalProduct.findMany({
    where: { status: { not: 'ARCHIVED' }, ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { titleEn: { contains: q, mode: 'insensitive' } }] } : {}) },
    select: { id: true, title: true, titleEn: true },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json({ data: rows.map((r) => ({ id: r.id, title: r.titleEn || r.title })) });
});

router.get('/pages', async (req: Request, res: Response) => {
  const productId = z.string().uuid().safeParse(req.query.productId);
  if (!productId.success) return res.status(400).json({ message: 'productId is required.' });
  res.json({ data: await listPlatformPages(productId.data) });
});

const generateSchema = z.object({
  productId: z.string().uuid(),
  platform: z.enum(PLATFORM_KEYS as [string, ...string[]]),
  platformName: z.string().trim().max(60).optional(),
  thankYouLine: z.string().trim().max(200).nullable().optional(),
  requireOrderUnlock: z.boolean().optional(),
});

router.post('/generate', async (req: Request, res: Response) => {
  const parsed = generateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  try {
    const { productId, platform, platformName, thankYouLine, requireOrderUnlock } = parsed.data;
    const page = await ensurePlatformPage({ productId, platform: platform as never, platformName });
    const updated = await updatePlatformPage(page.id, { ...(thankYouLine !== undefined ? { thankYouLine } : {}), ...(requireOrderUnlock !== undefined ? { requireOrderUnlock } : {}) });
    res.json({ data: updated });
  } catch (err) {
    fail(res, err, 'Could not create the access page.');
  }
});

router.get('/pages/:id/pdf', async (req: Request, res: Response) => {
  try {
    const pdf = await buildPlatformPdf(req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${ACCESS_PDF_NAME}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdf);
  } catch (err) {
    fail(res, err, 'Could not build the PDF.');
  }
});

router.put('/pages/:id', async (req: Request, res: Response) => {
  const parsed = z.object({ requireOrderUnlock: z.boolean().optional(), isActive: z.boolean().optional(), thankYouLine: z.string().trim().max(200).nullable().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  try {
    res.json({ data: await updatePlatformPage(req.params.id, parsed.data) });
  } catch (err) {
    fail(res, err, 'Could not update the access page.');
  }
});

router.post('/pages/:id/regenerate', async (req: Request, res: Response) => {
  try {
    res.json({ data: await regeneratePlatformToken(req.params.id) });
  } catch (err) {
    fail(res, err, 'Could not make a new link.');
  }
});

export default router;
