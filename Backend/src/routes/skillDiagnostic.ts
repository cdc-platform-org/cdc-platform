/**
 * Express router mounted at `/api/skill-diagnostic` (see server.ts). PUBLIC on purpose: this is the marketing funnel's first step, so
 * nobody has to sign in to take the test.
 * Endpoints:
 *   GET  /tracks    the tests on offer (id, title, number of questions)
 *   POST /start     { track, lang } -> { token, questions[] } (no answers in it); the token is signed and expires after 3 hours
 *   POST /submit    { token, answers: { questionId: pickedOptionIndex } } -> the report: level, strengths, gaps, tips, recommended courses
 * Abuse protection (the test itself costs no AI money, but a public endpoint is still limited): per-IP rate limits on start and submit, a global
 * daily ceiling on started tests that answers 503 instead of working when it is hit, and nothing is stored for an anonymous visitor.
 * Logic: services/skillDiagnostic/*, bank: data/skillDiagnostic/*.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { rateLimit } from '../middleware/rateLimit';
import { TRACKS, DiagnosticLang, trackById } from '../data/skillDiagnostic';
import { readSession, startSession, toAnswerIndexes } from '../services/skillDiagnostic/session';
import { scoreAnswers } from '../services/skillDiagnostic/scoring';
import { recommendCourses } from '../services/skillDiagnostic/recommend';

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
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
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
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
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

export default router;
