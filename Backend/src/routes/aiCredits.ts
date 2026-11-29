/**
 * Express router mounted at `/api/ai-credits` (see server.ts).
 * Endpoints:
 *   GET /costs   - the price list (credits per action, daily allowance, top-up packs); public
 *   GET /status  - the caller's day: allowance used/left, wallet, time until the renewal
 * Logic: services/aiCredits/. Buying a top-up: routes/payments/aiCreditsCheckout.ts.
 */
import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/auth';
import { DAILY_CREDITS, TOOL_CREDIT_COSTS, TOPUP_PACKS } from '../services/aiCredits/creditCosts';
import { getCreditStatus } from '../services/aiCredits/creditService';

const router = Router();

router.get('/costs', (_req: Request, res: Response) => {
  res.json({ data: { dailyCredits: DAILY_CREDITS, costs: TOOL_CREDIT_COSTS, packs: TOPUP_PACKS } });
});

router.get('/status', authenticate, async (req: Request, res: Response) => {
  res.json({ data: await getCreditStatus(req.user!.id) });
});

export default router;
