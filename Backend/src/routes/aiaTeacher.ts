/**
 * Express router mounted at `/api/aia-teacher` (see server.ts): the Aia
 * 4-skill language teacher (speaking, listening, reading, writing) for a
 * (sourceLanguage -> targetLanguage) pair.
 * Endpoints:
 *   GET  /config                 — languages (from the registry), levels, limits, today's usage
 *   GET  /usage                  — today's usage per cost component + remaining limits
 *   POST /attempts               — generate an exercise / open a speaking session (1 practice round)
 *   POST /attempts/:id/dialogue  — one speaking turn (1 practice round)
 *   POST /attempts/:id/submit    — grade an answer (listening/reading free, writing 1 round, speaking free)
 *   GET  /progress               — scores and recent mistakes saved in PostgreSQL
 *   GET  /demo/script            — Aia's fixed self-introduction + closing thanks in the explanation language
 *   POST /demo/ask               — presentation Q&A: Aia answers a jury question (1 practice round)
 *
 * Not routes/languageTeacher.ts — that is the older public Smart Reader at /api/language-teacher.
 * Same closed-test gate as /api/live-avatar. Thin: validation here, logic in
 * services/languageTeacher/attemptsService.ts, limits in services/liveAvatar/usageLedger.ts
 * (a hit answers 429 + code + suggest, so the limits hold without the UI).
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { byUser, liveAvatarGuard as guard } from '../middleware/liveAvatarAccess';
import { isTtsConfigured } from '../services/ai/azureSpeechService';
import { isSimliConfigured } from '../services/liveAvatar/simliSession';
import { respondWithKnownError } from '../services/liveAvatar/httpErrors';
import { getUsageSnapshot } from '../services/liveAvatar/usageLedger';
import { settleStaleSessions } from '../services/liveAvatar/videoSessions';
import { dialogueTurn, getProgress, startAttempt, submitAttempt } from '../services/languageTeacher/attemptsService';
import { askAia } from '../services/languageTeacher/demoService';
import { isLanguageTeacherAiConfigured } from '../services/languageTeacher/exerciseService';
import { CEFR_LEVELS, LANGUAGE_TEACHER_LIMITS, SKILLS, SOURCE_LANGUAGES, TARGET_LANGUAGES, getDemoScript, voiceLocale } from '../config/languageTeacher';
import { attemptIdSchema, demoAskSchema, demoScriptQuerySchema, dialogueSchema, progressQuerySchema, startAttemptSchema, submitSchema } from '../schemas/languageTeacherSchemas';

const router = Router();

const attemptRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, message: 'Too many practice requests. Please wait a few minutes.', keyGenerator: byUser });

async function usageFor(userId: string) {
  await settleStaleSessions(userId);
  return getUsageSnapshot(userId);
}

router.get('/config', ...guard, async (req: Request, res: Response) => {
  res.json({
    data: {
      // Everything a new language needs is in config/languageTeacher/languages.ts — the UI renders this list as-is.
      sourceLanguages: SOURCE_LANGUAGES.map((l) => ({ code: l.code })),
      targetLanguages: TARGET_LANGUAGES.map((l) => ({ code: l.code, speechLocale: voiceLocale(l.azureVoice), needsRomanization: l.needsRomanization })),
      levels: CEFR_LEVELS,
      skills: SKILLS,
      aiAvailable: isLanguageTeacherAiConfigured(),
      speechAvailable: isTtsConfigured(),
      videoAvailable: isSimliConfigured(),
      videoIdleSeconds: LANGUAGE_TEACHER_LIMITS.videoIdleSeconds,
      usage: await usageFor(req.user!.id),
    },
  });
});

router.get('/usage', ...guard, async (req: Request, res: Response) => {
  res.json({ data: await usageFor(req.user!.id) });
});

router.post('/attempts', ...guard, attemptRateLimit, async (req: Request, res: Response) => {
  const parsed = startAttemptSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  if (!isLanguageTeacherAiConfigured()) return res.status(501).json({ message: 'The AI teacher is not configured yet.' });
  const userId = req.user!.id;
  try {
    const attempt = await startAttempt(userId, parsed.data);
    res.status(201).json({ data: attempt, usage: await getUsageSnapshot(userId) });
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

router.post('/attempts/:id/dialogue', ...guard, attemptRateLimit, async (req: Request, res: Response) => {
  const id = attemptIdSchema.safeParse(req.params.id);
  const body = dialogueSchema.safeParse(req.body);
  if (!id.success || !body.success) return res.status(400).json({ message: 'Invalid request.' });
  const userId = req.user!.id;
  try {
    const turn = await dialogueTurn(userId, id.data, body.data);
    res.json({ data: turn, usage: await getUsageSnapshot(userId) });
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

router.post('/attempts/:id/submit', ...guard, attemptRateLimit, async (req: Request, res: Response) => {
  const id = attemptIdSchema.safeParse(req.params.id);
  const body = submitSchema.safeParse(req.body);
  if (!id.success || !body.success) return res.status(400).json({ message: 'Invalid request.' });
  const userId = req.user!.id;
  try {
    const result = await submitAttempt(userId, id.data, body.data);
    res.json({ data: result, usage: await getUsageSnapshot(userId) });
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

// The fixed self-introduction and closing thanks (no model call, no cost): the browser speaks them through the avatar.
router.get('/demo/script', ...guard, (req: Request, res: Response) => {
  const query = demoScriptQuerySchema.safeParse(req.query);
  if (!query.success) return res.status(400).json({ errors: query.error.errors });
  res.json({ data: getDemoScript(query.data.lang) });
});

router.post('/demo/ask', ...guard, attemptRateLimit, async (req: Request, res: Response) => {
  const parsed = demoAskSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  if (!isLanguageTeacherAiConfigured()) return res.status(501).json({ message: 'The AI teacher is not configured yet.' });
  const userId = req.user!.id;
  try {
    const reply = await askAia(userId, parsed.data);
    res.json({ data: reply, usage: await getUsageSnapshot(userId) });
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

router.get('/progress', ...guard, async (req: Request, res: Response) => {
  const query = progressQuerySchema.safeParse(req.query);
  if (!query.success) return res.status(400).json({ errors: query.error.errors });
  res.json({ data: await getProgress(req.user!.id, query.data) });
});

export default router;
