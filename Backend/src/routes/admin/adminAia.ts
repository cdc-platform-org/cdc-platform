/**
 * Express router mounted at `/api/admin/aia` (see server.ts). SUPER_ADMIN / MANAGER only.
 * Endpoints:
 *   GET /analytics?from=YYYY-MM-DD&to=YYYY-MM-DD      funnel, DAU/WAU/MAU, languages, daily visitors
 *   GET /analytics.csv?from=&to=                      the same as a CSV download
 *   GET /settings                                     AIA mentor / trial / exam parameters (defaults when never saved)
 *   PUT /settings                                     validated save, audit-logged
 */
import { Router, Request, Response } from 'express';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { aiaAnalyticsCsv, getAiaAnalytics, parseAiaRange } from '../../services/aia/analyticsReport';
import { aiaSettingsSchema, getAiaSettings, saveAiaSettings } from '../../services/aia/aiaSettings';
import { logAdminAction } from '../../services/account/auditLogService';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

router.get('/analytics', async (req: Request, res: Response) => {
  const range = parseAiaRange(req.query.from, req.query.to);
  if (!range) return res.status(400).json({ message: 'Invalid date range.' });
  res.json({ data: await getAiaAnalytics(range) });
});

router.get('/analytics.csv', async (req: Request, res: Response) => {
  const range = parseAiaRange(req.query.from, req.query.to);
  if (!range) return res.status(400).json({ message: 'Invalid date range.' });
  const report = await getAiaAnalytics(range);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="aia-analytics-${report.range.from}_${report.range.to}.csv"`);
  res.send(aiaAnalyticsCsv(report));
});

router.get('/settings', async (_req: Request, res: Response) => {
  res.json({ data: await getAiaSettings() });
});

router.put('/settings', async (req: Request, res: Response) => {
  const parsed = aiaSettingsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  await saveAiaSettings(parsed.data, req.user!.id);
  await logAdminAction({ action: 'aia.settings.update', targetType: 'SiteContent', targetId: 'aia-settings', performedById: req.user!.id, metadata: parsed.data });
  res.json({ data: parsed.data });
});

export default router;
