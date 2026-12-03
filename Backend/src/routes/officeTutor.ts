/**
 * Express router mounted at `/api/office-tutor` (see server.ts): help chat for the
 * CDC Office Tutor browser extension (/extension).
 *   POST /chat  {app, lang, question, selectedCell?, formulaBarText?, visibleError?}
 *            -> {data: {answer, showMe?, cached, usage}}
 * OFF by default: unless OFFICE_TUTOR_CHAT_ENABLED=true it answers 503 {code:'disabled'}
 * before auth, so nothing about the feature is reachable. Thin: logic in services/officeTutor/.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { isOfficeTutorChatEnabled } from '../config/officeTutor';
import { isAzureOpenAiConfigured } from '../services/ai/azureOpenAiService';
import { officeTutorChatSchema } from '../schemas/officeTutorSchemas';
import { answerOfficeQuestion, OfficeTutorLimitError } from '../services/officeTutor/officeTutorChatService';

const router = Router();

function requireEnabled(_req: Request, res: Response, next: NextFunction) {
  if (!isOfficeTutorChatEnabled()) return res.status(503).json({ message: 'disabled', code: 'disabled' });
  next();
}

// Burst guard on top of the daily limit (which only counts real model calls).
const chatRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: 'Too many questions. Please wait a minute.',
  keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
});

router.post('/chat', requireEnabled, authenticate, chatRateLimit, async (req: Request, res: Response) => {
  const parsed = officeTutorChatSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  if (!isAzureOpenAiConfigured()) return res.status(501).json({ message: 'The AI is not configured yet.' });
  try {
    const result = await answerOfficeQuestion(req.user!.id, parsed.data);
    res.json({ data: result });
  } catch (err) {
    if (err instanceof OfficeTutorLimitError) {
      return res.status(429).json({ message: err.message, code: err.code, limit: err.limit });
    }
    throw err;
  }
});

export default router;
