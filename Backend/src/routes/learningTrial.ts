/**
 * Express router mounted at `/api/learning-trial` (see server.ts).
 * Endpoints:
 *   GET  /status     the caller's trial state (NONE / ACTIVE / EXPIRED), days left, the course it opens, and whether they may still start it
 *   POST /activate   start the free 7-day trial (body: { courseId?, source? }); 409 TRIAL_ALREADY_USED when this account had one already
 * Own account only: the user id always comes from the token, never from the body. All logic is in services/learning/learningTrialService.ts.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { LearningTrialError, activateLearningTrial, getLearningTrialStatus } from '../services/learning/learningTrialService';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted);

const activateSchema = z.object({
  courseId: z.string().uuid().nullish(),
  source: z.enum(['diagnostic', 'course-page', 'dashboard', 'pricing']).nullish(),
});

const activateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, message: 'Too many attempts. Please wait a few minutes.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown' });

router.get('/status', async (req: Request, res: Response) => {
  res.json({ data: await getLearningTrialStatus(req.user!.id) });
});

router.post('/activate', activateLimit, async (req: Request, res: Response) => {
  const parsed = activateSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  try {
    const status = await activateLearningTrial(req.user!.id, { courseId: parsed.data.courseId ?? null, source: parsed.data.source ?? null, ip: req.ip });
    res.status(201).json({ data: status });
  } catch (err) {
    if (err instanceof LearningTrialError) return res.status(err.status).json({ message: err.message, code: err.code });
    throw err;
  }
});

export default router;
