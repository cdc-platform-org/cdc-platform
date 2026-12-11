/**
 * Express router mounted at `/api/site-content` (see server.ts).
 * Endpoints:
 *   GET /:page
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { FREE_PUBLIC_TOOLS } from '../config/digitalTools';
import { AIA_SETTINGS_PAGE } from '../services/aia/aiaSettings';
import { ADMIN_SIDEBAR_PAGE } from '../services/cms/adminSidebarConfig';
import { signEmbedsDeep } from '../services/integrations/bunnySignedEmbed';

const router = Router();

// Public — every page-content lookup the frontend does to render a page.
// Free tools (config/digitalTools.ts FREE_PUBLIC_TOOLS) are never sold: the
// public tool catalog reports them as DISABLED so the Digital Store and /tools
// drop their cards, while the tool itself stays open to everyone.
function hideFreeToolsFromCatalog(content: unknown): unknown {
  const tools = (content as { tools?: { slug?: string }[] } | null)?.tools;
  const list: { slug?: string; status?: string }[] = Array.isArray(tools) ? tools.map(tool => ({ ...tool })) : [];
  for (const slug of FREE_PUBLIC_TOOLS) {
    // Keep the admin's other fields (e.g. the instruction video), only force the status.
    const entry = list.find(tool => tool.slug === slug);
    if (entry) entry.status = 'DISABLED';
    else list.push({ slug, status: 'DISABLED' });
  }
  return { ...((content as object | null) ?? {}), tools: list };
}

router.get('/:page', async (req: Request, res: Response) => {
  // Internal AIA limits and the admin menu are read through their admin routes only.
  if (req.params.page === AIA_SETTINGS_PAGE || req.params.page === ADMIN_SIDEBAR_PAGE) return res.json({ data: null });
  const row = await prisma.siteContent.findUnique({ where: { page: req.params.page } });
  if (req.params.page === 'tool-catalog') {
    return res.json({ data: { page: 'tool-catalog', content: signEmbedsDeep(hideFreeToolsFromCatalog(row?.content ?? null)), updatedAt: row?.updatedAt ?? null } });
  }
  res.json({ data: row ? { page: row.page, content: signEmbedsDeep(row.content), updatedAt: row.updatedAt } : null });
});

export default router;
