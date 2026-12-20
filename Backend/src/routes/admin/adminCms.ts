/**
 * Express router mounted at `/api/admin/cms` (see server.ts).
 * Endpoints:
 *   GET /:page
 *   PUT /:page
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { logAdminAction } from '../../services/account/auditLogService';
import { invalidateToolVisibilityCache } from '../../middleware/toolVisibility';
import { extractBunnyStorageUrls, deleteBunnyStorageUrlIfManaged } from '../../services/integrations/bunnyStorage';
import { aboutHubSchema } from '../../services/cms/aboutHubSchema';
import { aiaBannerSchema, AIA_BANNER_PAGE } from '../../services/cms/aiaBannerSchema';

import { aiaTextsSchema, AIA_TEXTS_PAGE } from '../../services/cms/aiaTextsSchema';
import { ADMIN_SIDEBAR_PAGE } from '../../services/cms/adminSidebarConfig';

const router = Router();

function isHttpsUrl(value: string): boolean {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const updateContentSchema = z.object({
  // Deliberately unstructured — each page owns its own content shape (see
  // Frontend/src/types/siteContent.ts). Just needs to be a JSON object.
  content: z.record(z.string(), z.any()),
});

router.get('/:page', async (req: Request, res: Response) => {
  const row = await prisma.siteContent.findUnique({ where: { page: req.params.page } });
  res.json({ data: row ? { page: row.page, content: row.content, updatedAt: row.updatedAt } : null });
});

router.put('/:page', async (req: Request, res: Response) => {
  const result = updateContentSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  // The admin menu has its own SUPER_ADMIN-only route with its own validation (adminSidebarConfig.ts).
  if (req.params.page === ADMIN_SIDEBAR_PAGE) return res.status(403).json({ message: 'This page is not editable here.' });
  // Video tutorial records, settings and the recorder queue are written only by /api/admin/video-tutorials (checked uploads, job states).
  if (/^video-tutorials-(agent|settings|recorder|recorder-scripts)$/.test(req.params.page)) return res.status(403).json({ message: 'This page is not editable here.' });
  if (req.params.page === 'tool-catalog') {
    // AI tool instruction videos are embedded on paid tool pages: https only.
    const tools = Array.isArray(result.data.content.tools) ? result.data.content.tools as { slug?: unknown; instructionVideoUrl?: unknown }[] : [];
    const bad = tools.find(tool => typeof tool?.instructionVideoUrl === 'string' && tool.instructionVideoUrl.trim() && !isHttpsUrl(tool.instructionVideoUrl.trim()));
    if (bad) return res.status(400).json({ message: `Instruction video for "${String(bad.slug)}" must be an https:// link.` });
    // Store order (Digital Store AI tools section): a whole number, kept small so the list order stays readable.
    const badOrder = tools.find((tool) => {
      const order = (tool as { sortOrder?: unknown })?.sortOrder;
      return order !== undefined && order !== null && !(Number.isInteger(order) && Math.abs(order as number) <= 999);
    });
    if (badOrder) return res.status(400).json({ message: `Store order for "${String(badOrder.slug)}" must be a whole number from -999 to 999.` });
  }
  if (req.params.page === 'about') {
    const about = aboutHubSchema.safeParse(result.data.content);
    if (!about.success) return res.status(400).json({ errors: about.error.issues });
    result.data.content = about.data;
  }
  if (req.params.page === AIA_TEXTS_PAGE) {
    const texts = aiaTextsSchema.safeParse(result.data.content);
    if (!texts.success) return res.status(400).json({ errors: texts.error.issues });
    result.data.content = texts.data;
  }
  if (req.params.page === AIA_BANNER_PAGE) {
    const banner = aiaBannerSchema.safeParse(result.data.content);
    if (!banner.success) return res.status(400).json({ errors: banner.error.issues });
    result.data.content = banner.data;
  }

  // CMS content is unstructured JSON (each page owns its own shape), so
  // there's no page-specific "old imageUrl" field to compare — instead,
  // diff every Bunny-managed URL found anywhere in the old content against
  // the new content and clean up whatever dropped out (a replaced
  // heksCard.imageUrl, a removed gallery image, etc).
  const previous = await prisma.siteContent.findUnique({ where: { page: req.params.page }, select: { content: true } });

  const row = await prisma.siteContent.upsert({
    where: { page: req.params.page },
    update: { content: result.data.content, updatedById: req.user!.id },
    create: { page: req.params.page, content: result.data.content, updatedById: req.user!.id },
  });

  if (req.params.page === 'tool-catalog') invalidateToolVisibilityCache();

  if (previous) {
    const oldUrls = extractBunnyStorageUrls(previous.content);
    const newUrls = extractBunnyStorageUrls(result.data.content);
    for (const url of oldUrls) {
      if (!newUrls.has(url)) {
        // Fire-and-forget — the response shouldn't wait on Bunny, and a
        // failed cleanup just leaves harmless orphaned storage debris.
        deleteBunnyStorageUrlIfManaged(url).catch(() => {});
      }
    }
  }

  await logAdminAction({
    action: 'cms.page.update',
    targetType: 'SiteContent',
    targetId: row.page,
    performedById: req.user!.id,
  });
  res.json({ data: { page: row.page, content: row.content, updatedAt: row.updatedAt } });
});

export default router;
