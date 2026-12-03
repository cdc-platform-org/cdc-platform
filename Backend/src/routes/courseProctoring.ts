/**
 * Express router mounted at `/api/course-proctoring` (see server.ts) — the learner side of the Focus Guard that watches
 * individual AI-agent course lessons and their exam (no camera, no AI call: browser signals + an event log).
 * Endpoints:
 *   GET  /policy?courseId=&context=LESSON|EXAM&lessonId=   is the guard on, the learner's warnings, rules accepted, pause
 *   POST /events     { courseId, context, lessonId?, eventType }   one report; the server recomputes and returns the state
 * courseId may be the catalog course or its mentor course (the AI lesson page only knows the latter).
 * Logic: services/courseProctoring/.
 */
import { Router, Request, Response } from 'express';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { CourseMentorError } from '../services/courseMentorAgent/types';
import { getProctoringView, recordProctoringEvent } from '../services/courseProctoring';
import { proctoringEventSchema, proctoringPolicyQuerySchema } from '../schemas/courseProctoringSchemas';

const router = Router();
router.use(authenticate, requireApproved);

// A real learner trips this a handful of times per lesson; the cap only stops a script from filling the table.
const byUser = (req: Request) => `u:${req.user!.id}`;
const eventRateLimit = rateLimit({ windowMs: 60 * 1000, max: 60, keyGenerator: byUser, message: 'Too many reports. Please slow down.' });
// The lesson page asks on every lesson open and after a pause; a loop of GETs is not a real learner.
const policyRateLimit = rateLimit({ windowMs: 60 * 1000, max: 120, keyGenerator: byUser, message: 'Too many requests. Please slow down.' });

function fail(err: unknown, res: Response) {
  if (err instanceof CourseMentorError) return res.status(err.status).json({ code: err.code, message: err.message });
  console.error('[courseProctoring route]', err);
  return res.status(500).json({ message: 'Unexpected error.' });
}

router.get('/policy', policyRateLimit, async (req: Request, res: Response) => {
  const query = proctoringPolicyQuerySchema.safeParse(req.query);
  if (!query.success) return res.status(400).json({ errors: query.error.errors });
  try {
    res.json({ data: await getProctoringView(req.user!.id, query.data.courseId, { context: query.data.context, lessonId: query.data.context === 'EXAM' ? null : query.data.lessonId ?? null }) });
  } catch (err) {
    fail(err, res);
  }
});

router.post('/events', eventRateLimit, async (req: Request, res: Response) => {
  const body = proctoringEventSchema.safeParse(req.body);
  if (!body.success) return res.status(400).json({ errors: body.error.errors });
  try {
    res.json({ data: await recordProctoringEvent(req.user!.id, body.data.courseId, { eventType: body.data.eventType, context: body.data.context, lessonId: body.data.lessonId ?? null }) });
  } catch (err) {
    fail(err, res);
  }
});

export default router;
