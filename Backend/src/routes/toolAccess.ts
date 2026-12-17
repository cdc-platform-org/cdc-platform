/**
 * Express router mounted at `/api/tool-access` (see server.ts): the user side of the universal ecosystem tool access.
 * Endpoints:
 *   GET  /tools               - the registry (name, path, trial days, whether the auto-trial is on); public
 *   GET  /tools/:toolKey/showcase - the tool's landing showcase photos (admin-managed); public, [] = use defaults
 *   GET  /:toolKey            - the caller's ecosystem state for that tool + the tool's trial settings
 *   POST /:toolKey/trial      - start the one free auto-trial (called by <ToolAccessGate> right after sign-in)
 * Logic: services/toolAccess/toolAccessService.ts. Enforcement is in each tool's own routes
 * (requireDigitalToolAccess, services/marketplace/digitalToolAccessService.ts). Admin side: routes/admin/adminToolAccess.ts.
 */
import { Router, Request, Response } from 'express';
import { authenticate, requireApproved, requireNotBannedOrDeleted } from '../middleware/auth';
import { TOOL_NOT_ON_SALE, isToolOnSaleFor } from '../services/marketplace/toolCatalogStatus';
import { rateLimit } from '../middleware/rateLimit';
import { ECOSYSTEM_TOOLS, isEcosystemToolKey } from '../config/ecosystemTools';
import { resolveDigitalToolAccess } from '../services/marketplace/digitalToolAccessService';
import { ToolAccessError, getToolAccessConfig, startAutoTrial } from '../services/toolAccess/toolAccessService';
import { listShowcase } from '../services/toolAccess/toolShowcaseService';
import { signEmbedUrl, signEmbedsDeep } from '../services/integrations/bunnySignedEmbed';

const router = Router();

router.get('/tools', async (_req: Request, res: Response) => {
  const tools = await Promise.all(ECOSYSTEM_TOOLS.map(async (tool) => {
    const config = await getToolAccessConfig(tool.key);
    return { key: tool.key, name: tool.name, path: tool.path, standaloneHost: tool.standaloneHost, autoTrialEnabled: config.autoTrialEnabled, trialDays: config.defaultTrialDays, trialCredits: config.trialCredits, tutorialVideoUrl: signEmbedUrl(config.tutorialVideoUrl) };
  }));
  res.json({ data: tools });
});

router.get('/tools/:toolKey/showcase', async (req: Request, res: Response) => {
  if (!isEcosystemToolKey(req.params.toolKey)) return res.status(404).json({ code: 'UNKNOWN_TOOL', message: 'Unknown ecosystem tool.' });
  // Short public cache: the landing is static-ish and an admin change shows up within a minute.
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data: signEmbedsDeep(await listShowcase(req.params.toolKey)) });
});

router.get('/:toolKey', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const toolKey = req.params.toolKey;
  if (!isEcosystemToolKey(toolKey)) return res.status(404).json({ code: 'UNKNOWN_TOOL', message: 'Unknown ecosystem tool.' });
  const [config, access] = await Promise.all([getToolAccessConfig(toolKey), resolveDigitalToolAccess(req.user!.id, req.user!.email, toolKey)]);
  const ecosystem = access.ecosystem ?? null;
  // The auto-trial is offered only to someone with no access at all and no ecosystem row yet (once-only).
  const canStartTrial = config.autoTrialEnabled && !access.allowed && (!ecosystem || ecosystem.status === 'none');
  res.json({ data: {
    toolKey,
    allowed: access.allowed,
    source: access.source,
    accessEndsAt: access.endsAt,
    ecosystem,
    canStartTrial,
    trialDays: config.defaultTrialDays,
    trialCredits: config.trialCredits,
  } });
});

// Once-only and cheap; the limiter only stops scripted bursts.
const trialLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many requests. Please wait a moment.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'anon' });

router.post('/:toolKey/trial', authenticate, requireApproved, trialLimit, async (req: Request, res: Response) => {
  const toolKey = req.params.toolKey;
  if (!isEcosystemToolKey(toolKey)) return res.status(404).json({ code: 'UNKNOWN_TOOL', message: 'Unknown ecosystem tool.' });
  // A tool the admin hid (or set to coming soon / draft) starts no new trial (services/marketplace/toolCatalogStatus.ts).
  if (!(await isToolOnSaleFor(toolKey, req.user!.id))) return res.status(403).json(TOOL_NOT_ON_SALE);
  // Someone who already has the tool (paid, course, admin grant) keeps the trial for later instead of burning it.
  const current = await resolveDigitalToolAccess(req.user!.id, req.user!.email, toolKey);
  if (current.allowed && current.source !== 'TRIAL') return res.status(409).json({ code: 'ALREADY_HAS_ACCESS', message: 'You already have access to this tool.' });
  try {
    const ecosystem = await startAutoTrial(req.user!.id, toolKey, { ip: req.ip });
    res.status(201).json({ data: { ecosystem } });
  } catch (err) {
    if (err instanceof ToolAccessError) return res.status(err.status).json({ code: err.code, message: err.message });
    throw err;
  }
});

export default router;
