/**
 * Express router mounted at `/api/digital-tools` (see server.ts).
 * Endpoints:
 *   GET  /catalog          — price + trial rules for every AI tool (public)
 *   GET  /:key/access      — the caller's access source, trial state, price
 *   POST /:key/trial       — start the one free 7-day trial for this tool
 * The real enforcement is each tool's own backend routes
 * (requireDigitalToolAccess in services/marketplace/digitalToolAccessService.ts);
 * these endpoints only drive the Frontend paywall (DigitalToolAccessGate).
 */
import { Router, Request, Response } from 'express';
import { AI_TOOL_MONTHLY_PRICE_MINOR, AI_TOOL_SUBSCRIPTION_DAYS, aiToolPricingModel } from '../config/aiToolSubscriptions';
import { AI_TOOL_TRIAL_DAYS, AI_TOOL_TRIAL_RULES } from '../config/aiToolTrials';
import { DIGITAL_TOOLS, isDigitalToolKey } from '../config/digitalTools';
import { COLORING_PACKS } from '../services/coloringPages/coloringPacks';
import { calculateBookPrice, PRICE_PER_PAGE_TETRI } from '../services/childrensBook/bookStateService';
import { AUDIO_ADDON_PRICE_TETRI } from '../services/childrensBook/bookNarrationService';
import { ANIMATION_PRICE_TETRI } from '../services/childrensBook/bookAnimationPlan';
import { authenticate, requireApproved, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { getCollegeAiAccessStatus } from '../services/learning/collegeAiAccessService';
import { lockedCode, resolveDigitalToolAccess } from '../services/marketplace/digitalToolAccessService';
import { AiToolTrialError, startAiToolTrial } from '../services/marketplace/aiToolTrialService';
import { TOOL_NOT_ON_SALE, isToolOnSaleFor } from '../services/marketplace/toolCatalogStatus';

const router = Router();

// Book prices come from the same function checkout uses (5–20 pages).
const BOOK_PAGE_OPTIONS = [5, 10, 15, 20];

function pricingFor(key: string) {
  const model = aiToolPricingModel(key);
  if (model === 'MONTHLY') return { model, priceMinor: AI_TOOL_MONTHLY_PRICE_MINOR, periodDays: AI_TOOL_SUBSCRIPTION_DAYS };
  if (model === 'PER_BOOK') {
    // Same constants checkout charges: pages x 1 GEL, +5 GEL narration, +10 GEL animated video.
    const prices = BOOK_PAGE_OPTIONS.map(calculateBookPrice);
    return {
      model, priceMinor: PRICE_PER_PAGE_TETRI, perPageMinor: PRICE_PER_PAGE_TETRI,
      minBookMinor: Math.min(...prices), maxPriceMinor: Math.max(...prices), periodDays: null,
      addOns: [{ key: 'narration', priceMinor: AUDIO_ADDON_PRICE_TETRI }, { key: 'animation', priceMinor: ANIMATION_PRICE_TETRI }],
    };
  }
  if (model === 'CREDIT_PACKS') {
    const prices = COLORING_PACKS.map(pack => pack.priceTetri);
    return { model, priceMinor: Math.min(...prices), maxPriceMinor: Math.max(...prices), periodDays: null };
  }
  return { model: null, priceMinor: null, periodDays: null };
}

function trialRuleFor(key: string) {
  const rule = AI_TOOL_TRIAL_RULES[key];
  return rule ? { days: AI_TOOL_TRIAL_DAYS, cap: rule.cap, unit: rule.unit } : null;
}

router.get('/catalog', (_req: Request, res: Response) => {
  res.json({ data: DIGITAL_TOOLS.map(tool => ({ key: tool.key, ...pricingFor(tool.key), trial: trialRuleFor(tool.key) })) });
});

router.get('/:key/access', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const key = req.params.key;
  if (!isDigitalToolKey(key)) return res.status(404).json({ message: 'Unknown Digital Tool.' });
  const [access, college] = await Promise.all([
    resolveDigitalToolAccess(req.user!.id, req.user!.email, key),
    getCollegeAiAccessStatus(req.user!.id, key),
  ]);
  const pricing = pricingFor(key);
  res.json({ data: {
    allowed: access.allowed,
    source: access.source,
    accessEndsAt: access.endsAt,
    lockedReason: access.allowed ? null : lockedCode(access),
    trial: access.trial,
    // Universal ecosystem access row (tools in config/ecosystemTools.ts), null for other tools.
    ecosystem: access.ecosystem ?? null,
    // Course-linked access (Course.aiToolKeys) for this specific tool.
    collegeAccess: access.source === 'COURSE',
    collegeAccessEndsAt: college.endsAt,
    collegeAccessEnded: college.ended,
    subscriptionEndsAt: access.source === 'PAID' ? access.endsAt : null,
    pricing,
    // Kept for older clients that read the flat fields.
    priceMinor: pricing.priceMinor,
    periodDays: pricing.periodDays,
  } });
});

// A trial start is cheap but once-only; the limiter only stops scripted bursts.
const trialRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many requests. Please wait a moment.' });

router.post('/:key/trial', trialRateLimit, authenticate, requireApproved, async (req: Request, res: Response) => {
  const key = req.params.key;
  if (!isDigitalToolKey(key)) return res.status(404).json({ message: 'Unknown Digital Tool.' });
  // A tool the admin hid (or set to coming soon / draft) offers no new trial either (services/marketplace/toolCatalogStatus.ts).
  if (!(await isToolOnSaleFor(key, req.user!.id))) return res.status(403).json(TOOL_NOT_ON_SALE);
  const current = await resolveDigitalToolAccess(req.user!.id, req.user!.email, key);
  // Someone who already has access (bought, course, admin) keeps their
  // trial for later instead of burning it on top of paid access.
  if (current.allowed && current.source !== 'TRIAL') {
    return res.status(409).json({ code: 'ALREADY_HAS_ACCESS', message: 'You already have access to this tool.' });
  }
  // The universal auto-trial of an ecosystem tool already counts as this tool's one free trial.
  if (current.ecosystem && (current.ecosystem.trialUsed || current.ecosystem.status === 'revoked')) {
    return res.status(409).json({ code: 'TRIAL_ALREADY_USED', message: 'You have already used the free trial for this tool.' });
  }
  try {
    const trial = await startAiToolTrial(req.user!.id, key, { ip: req.ip });
    res.status(201).json({ data: { trial } });
  } catch (err) {
    if (err instanceof AiToolTrialError) {
      return res.status(err.code === 'TRIAL_NOT_OFFERED' ? 404 : err.code === 'TRIAL_EMAIL_UNVERIFIED' ? 403 : 409).json({ code: err.code, message: err.message });
    }
    throw err;
  }
});

export default router;
