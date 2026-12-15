/**
 * Express router mounted at `/api/skill-diagnostic` (see server.ts). PUBLIC on purpose: this is the marketing funnel's first step, so
 * nobody has to sign in to take the test.
 * Endpoints:
 *   GET  /tracks    the tests on offer (id, title, number of questions)
 *   POST /start     { track, lang } -> { token, questions[] } (no answers in it); the token is signed and expires after 3 hours
 *   POST /submit    { token, answers: { questionId: pickedOptionIndex } } -> the report: level, strengths, gaps, tips, recommended courses
 *   POST /goal/start   { goal, lang } -> { kind: 'goal', goal, lang, token, questions[] }: 5-8 questions the AI writes for THAT goal (the only AI cost of
 *                      this router); the token is sealed (encrypted + authenticated) and carries the answer key, the questions never do
 *   POST /goal/submit  { token, answers } -> the goal report: level and, per skill area, strong / improve / gap with a tip
 * Abuse protection: per-IP rate limits on start and submit, a global daily ceiling on started tests that answers 503 instead of working when it is hit,
 * and nothing is stored for an anonymous visitor. The fixed tracks cost no AI money; /goal/start does, so it has its own hourly limiter plus a per-address
 * daily budget, a global daily ceiling and a short per-goal cache (services/skillDiagnostic/goalLimits.ts): 429 or 503 with a `code` the page maps to a message.
 * Logic: services/skillDiagnostic/*, bank: data/skillDiagnostic/*, request schemas: schemas/skillDiagnosticGoalSchemas.ts.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { rateLimit } from '../middleware/rateLimit';
import { TRACKS, DiagnosticLang, trackById } from '../data/skillDiagnostic';
import { readSession, startSession, toAnswerIndexes } from '../services/skillDiagnostic/session';
import { scoreAnswers } from '../services/skillDiagnostic/scoring';
import { recommendCourses } from '../services/skillDiagnostic/recommend';
import { GoalDiagnosticError } from '../services/skillDiagnostic/goalQuestions';
import { startGoalDiagnostic, submitGoalDiagnostic } from '../services/skillDiagnostic/goalService';
import { budgetAddress } from '../services/skillDiagnostic/goalLimits';
import { goalStartSchema, goalSubmitSchema } from '../schemas/skillDiagnosticGoalSchemas';

const router = Router();

// Read on every call (not once at load) so the owner can tighten it with an environment change and tests can lower it.
export const dailyStartCeiling = (): number => (Number(process.env.SKILL_DIAGNOSTIC_DAILY_STARTS) > 0 ? Number(process.env.SKILL_DIAGNOSTIC_DAILY_STARTS) : 20_000);
let counter = { day: '', count: 0 };
/** Test hook: resets the in-memory daily counter. */
export const resetDailyStartCounter = () => { counter = { day: '', count: 0 }; };
function takeDailyStart(): boolean {
  const day = new Date().toISOString().slice(0, 10);
  if (counter.day !== day) counter = { day, count: 0 };
  if (counter.count >= dailyStartCeiling()) return false;
  counter.count += 1;
  return true;
}

const startLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, message: 'Too many tests started from this address. Please try again later.' });
const submitLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, message: 'Too many submissions from this address. Please try again later.' });

const langOf = (value: unknown): DiagnosticLang => (value === 'ka' ? 'ka' : 'en'); // every other site language reads the English questions

router.get('/tracks', (req: Request, res: Response) => {
  const lang = langOf(req.query.lang);
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ data: TRACKS.map((track) => ({ id: track.id, title: track.title[lang], questionCount: track.questions.length })) });
});

const startSchema = z.object({ track: z.string().trim().min(1).max(40), lang: z.string().trim().max(10).optional() });

router.post('/start', startLimit, (req: Request, res: Response) => {
  const parsed = startSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const track = trackById(parsed.data.track);
  if (!track) return res.status(404).json({ message: 'Unknown test.', code: 'UNKNOWN_TRACK' });
  if (!takeDailyStart()) return res.status(503).json({ message: 'The free test is very busy right now. Please try again a little later.', code: 'DAILY_CEILING' });
  const lang = langOf(parsed.data.lang);
  const { token, questions } = startSession(track, lang);
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ data: { track: track.id, title: track.title[lang], lang, token, questions } });
});

const submitSchema = z.object({
  token: z.string().min(10).max(4000),
  lang: z.string().trim().max(10).optional(),
  answers: z.record(z.string().max(40), z.number().int().min(0).max(9)).refine((answers) => Object.keys(answers).length <= 40, 'Too many answers.'),
});

router.post('/submit', submitLimit, async (req: Request, res: Response) => {
  const parsed = submitSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const session = readSession(parsed.data.token);
  if (!session) return res.status(403).json({ message: 'This test session is not valid or has expired. Please start the test again.', code: 'BAD_SESSION' });
  const track = trackById(session.t);
  if (!track) return res.status(403).json({ message: 'This test session is not valid.', code: 'BAD_SESSION' });
  const lang = langOf(parsed.data.lang);
  const picked = toAnswerIndexes(session, parsed.data.answers, track.questions);
  const report = scoreAnswers(track, picked, lang);
  const recommendations = await recommendCourses(track, lang);
  res.set('Cache-Control', 'no-store');
  res.json({ data: { ...report, recommendations, recommendedCourseId: recommendations[0]?.courseId ?? null } });
});

// ---- Goal flow: AI-written questions for the visitor's own goal -------------------------------------------------------------------------------------
// The hourly limiter counts every request (cache hits too); the daily per-address and global budgets of REAL model calls are in goalService / goalLimits.
// Both count by budgetAddress(): an IPv6 visitor's whole /64 is one bucket and an "ip:port" form is the plain address, so rotating addresses does not reset them.
const byAddress = (req: Request) => budgetAddress(req.ip ?? 'unknown');
const goalStartLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, keyGenerator: byAddress, message: 'Too many tests started from this address. Please try again later.' });
const goalSubmitLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, keyGenerator: byAddress, message: 'Too many submissions from this address. Please try again later.' });

router.post('/goal/start', goalStartLimit, async (req: Request, res: Response) => {
  const parsed = goalStartSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  try {
    const data = await startGoalDiagnostic({ goal: parsed.data.goal, lang: langOf(parsed.data.lang), ip: req.ip ?? 'unknown' });
    res.set('Cache-Control', 'no-store');
    res.status(201).json({ data });
  } catch (err) {
    if (err instanceof GoalDiagnosticError) return res.status(err.status).json({ message: err.message, code: err.code });
    throw err;
  }
});

router.post('/goal/submit', goalSubmitLimit, (req: Request, res: Response) => {
  const parsed = goalSubmitSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const report = submitGoalDiagnostic(parsed.data.token, parsed.data.answers);
  if (!report) return res.status(403).json({ message: 'This test session is not valid or has expired. Please start the test again.', code: 'BAD_SESSION' });
  res.set('Cache-Control', 'no-store');
  res.json({ data: report });
});

export default router;
