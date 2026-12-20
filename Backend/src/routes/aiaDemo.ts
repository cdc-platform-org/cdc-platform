/**
 * Express router mounted at `/api/aia-demo` (see server.ts): the stage demo page
 * /dashboard/aia-demo, where Aia is CDC's "Lego architect" - she talks to a guest
 * (voice or text) and builds a personal course on a live canvas.
 * Endpoints:
 *   GET  /config       - is the model / speech available, today's usage (shown behind a small icon), the effort tiers
 *   GET  /effort       - only the effort-tier status: [{ tier, available, remaining, limit, resetAt }] (the picker
 *                        re-reads it when a deep window frees up)
 *   POST /turn         - one conversation turn -> Aia's spoken line + the updated canvas (1 practice round;
 *                        the stage buttons "who" and "free" are fixed copy and cost nothing)
 *   POST /module-ask   - a short answer about one module card (1 practice round); with `moduleId` of a saved
 *                        plan (routes/aiaPlans.ts) the exchange is kept in that module's mini chat
 *
 * Speech goes through the existing /api/live-avatar/speech (TTS) and /stt, which
 * is the only other thing this page calls: Azure OpenAI + Azure Speech, no Simli.
 * Same closed-test gate and per-user daily limits as /api/aia-teacher (a limit hit
 * answers 429 + code). Thin: validation here, logic in services/aiaDemo/.
 * Both POSTs take an optional `tier` (auto / fast / deep, services/ai/aiQuotaService.ts). An exhausted deep quota is
 * NOT an error: the fast tier answers, `data.effort` says `fallbackApplied: true` + `resetAt`, and every answer carries
 * the fresh `effortTiers` list.
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { byUser, liveAvatarGuard as guard } from '../middleware/liveAvatarAccess';
import { isTtsConfigured } from '../services/ai/azureSpeechService';
import { respondWithKnownError } from '../services/liveAvatar/httpErrors';
import { getUsageSnapshot } from '../services/liveAvatar/usageLedger';
import { isAzureOpenAiConfigured } from '../services/ai/azureOpenAiService';
import { getEffortStatus } from '../services/ai/aiQuotaService';
import { askModule, runTurn } from '../services/aiaDemo/aiaDemoService';
import { PlanError, assertModuleOwned, saveModuleExchange } from '../services/aiaPlan/planService';
import { demoTurnSchema, moduleAskSchema } from '../schemas/aiaDemoSchemas';

const router = Router();

const demoRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, message: 'Too many demo requests. Please wait a few minutes.', keyGenerator: byUser });

router.get('/config', ...guard, async (req: Request, res: Response) => {
  res.json({
    data: {
      // Azure OpenAI only: a Gemini key alone does not make this demo available (its model calls are azureOnly).
      aiAvailable: isAzureOpenAiConfigured(),
      speechAvailable: isTtsConfigured(),
      usage: await getUsageSnapshot(req.user!.id),
      effortTiers: await getEffortStatus(req.user!.id),
    },
  });
});

router.get('/effort', ...guard, demoRateLimit, async (req: Request, res: Response) => {
  res.json({ data: { tiers: await getEffortStatus(req.user!.id) } });
});

router.post('/turn', ...guard, demoRateLimit, async (req: Request, res: Response) => {
  const parsed = demoTurnSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { scene, language } = parsed.data;
  // Fixed Georgian scenes need no model. The design scene never answers 501: it falls back to the prepared scenario.
  const needsModel = scene === undefined || (scene !== 'design' && language !== 'ka');
  if (needsModel && !isAzureOpenAiConfigured()) return res.status(501).json({ message: 'The AI is not configured yet.' });
  const userId = req.user!.id;
  try {
    const result = await runTurn(userId, parsed.data);
    res.json({ data: result, usage: await getUsageSnapshot(userId), effortTiers: await getEffortStatus(userId) });
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

router.post('/module-ask', ...guard, demoRateLimit, async (req: Request, res: Response) => {
  const parsed = moduleAskSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  if (!isAzureOpenAiConfigured()) return res.status(501).json({ message: 'The AI is not configured yet.' });
  const userId = req.user!.id;
  const { moduleId, tier, ...question } = parsed.data;
  try {
    // Ownership first: a module id of someone else (or an archived plan) is a 404 before any model call is spent.
    if (moduleId) await assertModuleOwned(userId, moduleId);
    const result = await askModule(userId, question, tier);
    // The answer is already paid for: a full or vanished mini chat must not turn it into an error.
    let saved = false;
    if (moduleId) {
      try {
        await saveModuleExchange(userId, moduleId, question.question, result.answer);
        saved = true;
      } catch (err) {
        if (!(err instanceof PlanError)) throw err;
      }
    }
    res.json({ data: result, usage: await getUsageSnapshot(userId), effortTiers: await getEffortStatus(userId), ...(moduleId ? { saved } : {}) });
  } catch (err) {
    if (err instanceof PlanError) return res.status(err.status).json({ message: err.message, code: err.code });
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

export default router;
