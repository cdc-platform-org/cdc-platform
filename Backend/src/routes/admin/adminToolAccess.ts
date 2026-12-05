/**
 * Express router mounted at `/api/admin/tool-access` (see server.ts): admin control of the universal ecosystem
 * tool access. SUPER_ADMIN and MANAGER only; every change is written to the audit log.
 * Endpoints:
 *   GET   /configs                          - trial settings of every ecosystem tool
 *   PUT   /configs/:toolKey                 - { autoTrialEnabled, defaultTrialDays, trialCredits, tutorialVideoUrl? }
 *   GET   /users/:userId                    - the user's state for every ecosystem tool + wallet credits
 *   POST  /users/:userId/:toolKey/extend    - { days } | { until } | { unlimited: true }
 *   POST  /users/:userId/:toolKey/revoke    - stop the ecosystem access at once
 *   POST  /users/:userId/credits            - { credits, toolKey? } test credits into the wallet
 *   *     /configs/:toolKey/showcase/...      - landing showcase photos (routes/admin/adminToolShowcase.ts)
 * Logic: services/toolAccess/adminToolAccessService.ts. Schemas: schemas/toolAccessSchemas.ts.
 */
import { Router, Request, Response } from 'express';
import { authenticate, requireAdminRole, requireNotBannedOrDeleted } from '../../middleware/auth';
import { logAdminAction } from '../../services/account/auditLogService';
import { extendToolAccessSchema, testCreditsSchema, toolAccessConfigSchema } from '../../schemas/toolAccessSchemas';
import { ToolAccessError } from '../../services/toolAccess/toolAccessService';
import {
  extendToolAccess, grantTestCredits, listToolAccessConfigs, listUserToolAccess, revokeToolAccess, saveToolAccessConfig, type ExtendInput,
} from '../../services/toolAccess/adminToolAccessService';
import showcaseRouter from './adminToolShowcase';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

function fail(res: Response, err: unknown) {
  if (err instanceof ToolAccessError) return res.status(err.status).json({ code: err.code, message: err.message });
  throw err;
}

// Landing showcase photos; mounted after the guard above, so it is admin-only too.
router.use('/configs/:toolKey/showcase', showcaseRouter);

router.get('/configs', async (_req: Request, res: Response) => {
  res.json({ data: await listToolAccessConfigs() });
});

router.put('/configs/:toolKey', async (req: Request, res: Response) => {
  const parsed = toolAccessConfigSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'INVALID_INPUT', errors: parsed.error.errors });
  try {
    const config = await saveToolAccessConfig(req.user!.id, req.params.toolKey, parsed.data);
    await logAdminAction({ action: 'TOOL_ACCESS_CONFIG_UPDATED', targetType: 'TOOL_ACCESS_CONFIG', targetId: req.params.toolKey, performedById: req.user!.id, metadata: parsed.data });
    res.json({ data: config });
  } catch (err) {
    fail(res, err);
  }
});

router.get('/users/:userId', async (req: Request, res: Response) => {
  try {
    res.json({ data: await listUserToolAccess(req.params.userId) });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/users/:userId/:toolKey/extend', async (req: Request, res: Response) => {
  const parsed = extendToolAccessSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'INVALID_INPUT', errors: parsed.error.errors });
  const input: ExtendInput = 'until' in parsed.data ? { until: new Date(parsed.data.until) } : parsed.data;
  try {
    const access = await extendToolAccess(req.user!.id, req.params.userId, req.params.toolKey, input);
    await logAdminAction({ action: 'TOOL_ACCESS_EXTENDED', targetType: 'USER', targetId: req.params.userId, performedById: req.user!.id, metadata: { toolKey: req.params.toolKey, ...parsed.data, expiresAt: access.expiresAt, isUnlimited: access.isUnlimited } });
    res.json({ data: access });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/users/:userId/:toolKey/revoke', async (req: Request, res: Response) => {
  try {
    const access = await revokeToolAccess(req.user!.id, req.params.userId, req.params.toolKey);
    await logAdminAction({ action: 'TOOL_ACCESS_REVOKED', targetType: 'USER', targetId: req.params.userId, performedById: req.user!.id, metadata: { toolKey: req.params.toolKey } });
    res.json({ data: access });
  } catch (err) {
    fail(res, err);
  }
});

router.post('/users/:userId/credits', async (req: Request, res: Response) => {
  const parsed = testCreditsSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'INVALID_INPUT', errors: parsed.error.errors });
  try {
    const balance = await grantTestCredits(req.user!.id, req.params.userId, parsed.data.credits, parsed.data.toolKey ?? null);
    await logAdminAction({ action: 'TEST_CREDITS_GRANTED', targetType: 'USER', targetId: req.params.userId, performedById: req.user!.id, metadata: { credits: parsed.data.credits, toolKey: parsed.data.toolKey ?? null } });
    res.json({ data: { creditBalance: balance } });
  } catch (err) {
    fail(res, err);
  }
});

export default router;
