/**
 * Express router mounted at `/api/office-tutor` (see server.ts): help chat for the
 * CDC Office Tutor browser extension (/extension).
 *   POST   /chat          {app, lang, question, selectedCell?, formulaBarText?, visibleError?}
 *                         -> {data: {answer, showMe?, lessonId?, sources?, logId, cached, answerSource, usage}}
 *   POST   /rate          {logId, rating: 1 | -1}  thumbs up/down on one's own answer
 *   POST   /device-token  website session only -> {data: {token}} for the extension (see deviceTokens.ts)
 *   DELETE /device-token  website session only: sign out every extension of this user
 * /chat and /rate accept the extension token (`ot_...`) or the normal session.
 * OFF by default: unless the env gate OFFICE_TUTOR_CHAT_ENABLED=true AND the admin switch
 * (/admin/office-tutor) are both on, chat/rate answer 503 {code:'disabled'} before auth.
 * Thin: logic in services/officeTutor/.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { isAzureOpenAiConfigured } from '../services/ai/azureOpenAiService';
import { officeTutorChatSchema, officeTutorRateSchema } from '../schemas/officeTutorSchemas';
import { answerOfficeQuestion, OfficeTutorLimitError } from '../services/officeTutor/officeTutorChatService';
import { chatGate, OfficeTutorSettingsView } from '../services/officeTutor/settings';
import { DEVICE_TOKEN_PREFIX, issueDeviceToken, officeTutorAuth, revokeAllDeviceTokens } from '../services/officeTutor/deviceTokens';
import { rateAnswer } from '../services/officeTutor/questionLog';

const router = Router();

async function requireEnabled(_req: Request, res: Response, next: NextFunction) {
  const gate = await chatGate();
  if (!gate.open) return res.status(503).json({ message: 'disabled', code: 'disabled' });
  res.locals.officeTutorSettings = gate.settings;
  next();
}

// Burst guard on top of the daily limit (which only counts real model answers).
const chatRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: 'Too many questions. Please wait a minute.',
  keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
});
const tokenRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: 'Too many sign-ins. Please try again later.',
  keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
});

router.post('/chat', requireEnabled, officeTutorAuth, chatRateLimit, async (req: Request, res: Response) => {
  const parsed = officeTutorChatSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  if (!isAzureOpenAiConfigured()) return res.status(501).json({ message: 'The AI is not configured yet.' });
  try {
    const result = await answerOfficeQuestion(req.user!.id, parsed.data, res.locals.officeTutorSettings as OfficeTutorSettingsView);
    res.json({ data: result });
  } catch (err) {
    if (err instanceof OfficeTutorLimitError) {
      return res.status(429).json({ message: err.message, code: err.code, limit: err.limit });
    }
    throw err;
  }
});

router.post('/rate', requireEnabled, officeTutorAuth, chatRateLimit, async (req: Request, res: Response) => {
  const parsed = officeTutorRateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const ok = await rateAnswer(req.user!.id, parsed.data.logId, parsed.data.rating);
  if (!ok) return res.status(404).json({ message: 'Answer not found.' });
  res.json({ data: { ok: true } });
});

// An extension token must not mint more tokens: only a real website session may.
function rejectDeviceToken(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization ?? '';
  if (h.startsWith(`Bearer ${DEVICE_TOKEN_PREFIX}`)) return res.status(403).json({ message: 'Sign in on the website.' });
  next();
}

router.post('/device-token', rejectDeviceToken, authenticate, tokenRateLimit, async (req: Request, res: Response) => {
  const token = await issueDeviceToken(req.user!.id);
  res.status(201).json({ data: { token } });
});

router.delete('/device-token', rejectDeviceToken, authenticate, async (req: Request, res: Response) => {
  const revoked = await revokeAllDeviceTokens(req.user!.id);
  res.json({ data: { revoked } });
});

export default router;
