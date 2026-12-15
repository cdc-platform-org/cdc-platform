/**
 * Express router mounted at `/api/english-voice` (see server.ts): voice practice with the AI English mentor for the lessons of
 * English courses - a phrase-pronunciation drill and a roleplay (investor, client, partner, contact) of at most 12 replicas with
 * written feedback at the end. Speech is recognised and spoken in the browser (free Web Speech API); only text comes here.
 *   POST /start     { source: { kind: PERSONAL | COURSE, lessonId }, startup? }  -> mode, role, phrases
 *   POST /roleplay  { source, history[], text | null, locale, startup? }         -> the agent's next line, or the closing line + feedback
 * `startup` = the learner's short startup brief (<= 900 chars, fenced as data in the prompts).
 * Access is the lesson's own (services/englishVoice/lessonContext.ts); model calls take daily units and count against the monthly
 * AI budget. Thin: validation here, rules in services/englishVoice/.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { CourseMentorError } from '../services/courseMentorAgent/types';
import { PersonalCourseError } from '../services/personalCourses';
import { roleplayTurn, startPractice } from '../services/englishVoice/practice';
import { roleplayTurnSchema, startPracticeSchema } from '../schemas/englishVoiceSchemas';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted);

const byUser = (req: Request): string => req.user?.id ?? req.ip ?? 'unknown';
const turnLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, message: 'Too many messages. Please wait a few minutes.', keyGenerator: byUser });
const startLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: 'Too many practice sessions. Please wait a few minutes.', keyGenerator: byUser });

const handle = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof CourseMentorError || err instanceof PersonalCourseError) {
      res.status(err.status).json({ message: err.message, code: err.code, ...(err instanceof PersonalCourseError ? err.details ?? {} : {}) });
      return;
    }
    // Provider errors (an SDK error with its own status) must not show provider internals to the learner.
    if (typeof (err as { status?: unknown })?.status === 'number') {
      console.error('[englishVoice] AI provider error, status', (err as { status: number }).status);
      res.status(502).json({ message: 'The AI service could not answer right now. Please try again.', code: 'AI_UNAVAILABLE' });
      return;
    }
    next(err);
  }
};

router.post('/start', startLimit, handle(async (req, res) => {
  const parsed = startPracticeSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  res.json({ data: await startPractice(req.user!.id, parsed.data.source, parsed.data.startup) });
}));

router.post('/roleplay', turnLimit, handle(async (req, res) => {
  const parsed = roleplayTurnSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ errors: parsed.error.issues }); return; }
  const { source, history, text, locale, startup } = parsed.data;
  res.json({ data: await roleplayTurn(req.user!.id, source, history, text, locale, startup) });
}));

export default router;
