/**
 * Express router mounted at `/api/aia-plan` (see server.ts): the personal learning plan Aia builds with a student
 * in /dashboard/aia-demo, saved so it survives a reload - with progress, pause/resume and the conversation.
 * Endpoints (all behind the same gate as /api/aia-demo; every query is scoped to the caller, someone else's
 * plan or module answers 404 exactly like a missing one):
 *   GET   /current              - the plan to show (ACTIVE, PAUSED, or COMPLETED until a new diagnostic) or null
 *   GET   /history              - the user's plans, newest first (summary only)
 *   POST  /                     - save a plan from the canvas Aia built (409 PLAN_EXISTS while another one is open)
 *   PUT   /current              - { planId, canvas } the course changed in the conversation: update THAT plan, keep progress
 *   PATCH /modules/:id          - { completed } mark a module done / not done (idempotent)
 *   POST  /pause | /resume      - { planId } idempotent
 *   POST  /archive              - { planId? } "new diagnostic": the plan moves to the archive
 *   POST  /messages             - { planId, lines } append the newest conversation lines to that plan
 *   GET   /modules/:id/messages - the mini chat of one module
 * Thin: validation here, rules in services/aiaPlan/planService.ts.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { byUser, liveAvatarGuard as guard } from '../middleware/liveAvatarAccess';
import { PlanError, appendLines, archiveCurrentPlan, createPlan, getCurrentPlan, listPlanHistory, moduleMessages, pausePlan, resumePlan, setModuleCompleted, syncPlan } from '../services/aiaPlan/planService';
import { archiveSchema, linesSchema, moduleMarkSchema, planCreateSchema, planSyncSchema, planTargetSchema, uuidSchema } from '../schemas/aiaPlanSchemas';

const router = Router();

const planRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 240, message: 'Too many requests. Please wait a few minutes.', keyGenerator: byUser });
// Saving a whole new plan is the heaviest write (a canvas plus the conversation); a student starts a few plans a day, not hundreds.
const createRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: 'Too many new plans. Please wait a few minutes.', keyGenerator: byUser });

// Async route wrapper: typed PlanErrors become their HTTP answer, everything else goes to the global error handler.
const handle = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof PlanError) {
      res.status(err.status).json({ message: err.message, code: err.code });
      return;
    }
    next(err);
  }
};

// An id that is not even a uuid cannot belong to anyone: same 404 as an unknown or foreign one.
const idParam = (req: Request): string => {
  const parsed = uuidSchema.safeParse(req.params.id);
  if (!parsed.success) throw new PlanError('No such plan or module.', 404, 'NOT_FOUND');
  return parsed.data;
};

router.get('/current', ...guard, planRateLimit, handle(async (req, res) => {
  res.json({ data: await getCurrentPlan(req.user!.id) });
}));

router.get('/history', ...guard, planRateLimit, handle(async (req, res) => {
  res.json({ data: await listPlanHistory(req.user!.id) });
}));

router.post('/', ...guard, planRateLimit, createRateLimit, handle(async (req, res) => {
  const parsed = planCreateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.status(201).json({ data: await createPlan(req.user!.id, parsed.data) });
}));

router.put('/current', ...guard, planRateLimit, handle(async (req, res) => {
  const parsed = planSyncSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await syncPlan(req.user!.id, parsed.data) });
}));

router.patch('/modules/:id', ...guard, planRateLimit, handle(async (req, res) => {
  const moduleId = idParam(req);
  const parsed = moduleMarkSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await setModuleCompleted(req.user!.id, moduleId, parsed.data.completed) });
}));

router.post('/pause', ...guard, planRateLimit, handle(async (req, res) => {
  const parsed = planTargetSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await pausePlan(req.user!.id, parsed.data.planId) });
}));

router.post('/resume', ...guard, planRateLimit, handle(async (req, res) => {
  const parsed = planTargetSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await resumePlan(req.user!.id, parsed.data.planId) });
}));

router.post('/archive', ...guard, planRateLimit, handle(async (req, res) => {
  const parsed = archiveSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await archiveCurrentPlan(req.user!.id, parsed.data.planId) });
}));

router.post('/messages', ...guard, planRateLimit, handle(async (req, res) => {
  const parsed = linesSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await appendLines(req.user!.id, parsed.data.planId, parsed.data.lines) });
}));

router.get('/modules/:id/messages', ...guard, planRateLimit, handle(async (req, res) => {
  res.json({ data: await moduleMessages(req.user!.id, idParam(req)) });
}));

export default router;
