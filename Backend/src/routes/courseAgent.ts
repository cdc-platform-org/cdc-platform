/**
 * Express router mounted at `/api/course-agent` (see server.ts) — the student side of AI-led courses
 * (AI teacher agent with weekly-refreshed knowledge). Lessons, chat and tasks reuse
 * /api/course-mentor/learn; this router adds joining, Pitch Studio and Investor Q&A.
 * Endpoints:
 *   PUT  /sessions/:sessionId/locale        { locale }  switch the explanation language
 *   GET  /qa/:sessionId
 *   POST /qa/:sessionId/answer              { answer }
 *   POST /:courseId/join
 *   GET  /:courseId/project
 *   PUT  /:courseId/project                 { startupName, oneLiner?, profile }
 *   POST /:courseId/deck                    multipart "file" (PDF / PPTX, <= 15 MB)
 *   PUT  /:courseId/deck                    { text } or { link }   (Google Slides)
 *   DELETE /:courseId/deck
 *   POST /:courseId/drafts/evaluate         { section, text, locale }
 *   GET  /:courseId/drafts?section=
 *   POST /:courseId/qa                      { persona, locale, maxTurns? }
 *   GET  /:courseId/qa
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { CourseMentorError } from '../services/courseMentorAgent/types';
import {
  joinAgentCourse,
  setSessionLocale,
  saveProject,
  getProject,
  projectSchema,
  evaluateDraft,
  listDrafts,
  startQaSession,
  answerQaTurn,
  getQaSession,
  listQaSessions,
  normalizeLocale,
  assertDeckAllowed,
  saveDeckFromFile,
  saveDeckFromText,
  removeDeck,
  MAX_DECK_BYTES,
} from '../services/courseAgent';

const router = Router();
router.use(authenticate, requireApproved);

const byUser = (req: Request) => `u:${req.user!.id}`;
const aiRateLimit = rateLimit({ windowMs: 60 * 1000, max: 10, keyGenerator: byUser, message: 'Too many requests. Please slow down a little.' });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_DECK_BYTES, files: 1, fields: 5 } });
const deckFile = (req: Request, res: Response, next: NextFunction) =>
  upload.single('file')(req, res, (err: unknown) => {
    if (!err) return next();
    const tooBig = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({ code: tooBig ? 'DECK_TOO_BIG' : 'DECK_TYPE', message: tooBig ? 'The file is larger than 15 MB.' : 'Upload one PDF or PPTX file.' });
  });
const deckTextSchema = z.object({ text: z.string().max(60_000).optional(), link: z.string().trim().max(500).optional() });

const handle =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof CourseMentorError) return res.status(err.status).json({ code: err.code, message: err.message });
      if (err && typeof err === 'object' && 'issues' in err) return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Invalid input.' });
      console.error('[courseAgent route]', err);
      return res.status(500).json({ message: 'The AI teacher is temporarily unavailable. Please try again.' });
    }
  };

const uiLocale = (req: Request, bodyLocale?: unknown) => normalizeLocale(bodyLocale ?? req.headers['accept-language'] ?? 'ka');

router.put('/sessions/:sessionId/locale', handle(async (req, res) => {
  res.json({ data: await setSessionLocale(req.user!.id, req.params.sessionId, uiLocale(req, req.body?.locale)) });
}));

router.get('/qa/:sessionId', handle(async (req, res) => {
  res.json({ data: await getQaSession(req.user!.id, req.params.sessionId) });
}));

router.post('/qa/:sessionId/answer', aiRateLimit, handle(async (req, res) => {
  res.json({ data: await answerQaTurn(req.user!.id, req.params.sessionId, String(req.body?.answer ?? '')) });
}));

router.post('/:courseId/join', handle(async (req, res) => {
  res.json({ data: await joinAgentCourse(req.user!.id, req.params.courseId) });
}));

router.get('/:courseId/project', handle(async (req, res) => {
  res.json({ data: await getProject(req.user!.id, req.params.courseId) });
}));

router.put('/:courseId/project', handle(async (req, res) => {
  res.json({ data: await saveProject(req.user!.id, req.params.courseId, projectSchema.parse(req.body)) });
}));

// Access first: multer would otherwise buffer 15 MB for anyone who is signed in.
const deckGate = (req: Request, res: Response, next: NextFunction) =>
  handle(async () => {
    await assertDeckAllowed(req.user!.id, req.params.courseId);
    next();
  })(req, res);

router.post('/:courseId/deck', aiRateLimit, deckGate, deckFile, handle(async (req, res) => {
  if (!req.file) return res.status(400).json({ code: 'DECK_TYPE', message: 'Upload a PDF or PPTX file.' });
  // Multer gives the name as latin1 bytes; Georgian file names arrive as UTF-8.
  const originalname = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  res.json({ data: await saveDeckFromFile(req.user!.id, req.params.courseId, { buffer: req.file.buffer, originalname, mimetype: req.file.mimetype }) });
}));

router.put('/:courseId/deck', aiRateLimit, handle(async (req, res) => {
  res.json({ data: await saveDeckFromText(req.user!.id, req.params.courseId, deckTextSchema.parse(req.body)) });
}));

router.delete('/:courseId/deck', handle(async (req, res) => {
  res.json({ data: await removeDeck(req.user!.id, req.params.courseId) });
}));

router.post('/:courseId/drafts/evaluate', aiRateLimit, handle(async (req, res) => {
  res.json({ data: await evaluateDraft(req.user!.id, req.params.courseId, { section: String(req.body?.section ?? ''), text: String(req.body?.text ?? ''), locale: uiLocale(req, req.body?.locale) }) });
}));

router.get('/:courseId/drafts', handle(async (req, res) => {
  const section = typeof req.query.section === 'string' ? req.query.section : undefined;
  res.json({ data: await listDrafts(req.user!.id, req.params.courseId, section) });
}));

router.post('/:courseId/qa', aiRateLimit, handle(async (req, res) => {
  const maxTurns = Number.isFinite(Number(req.body?.maxTurns)) ? Number(req.body.maxTurns) : undefined;
  res.json({ data: await startQaSession(req.user!.id, req.params.courseId, { persona: String(req.body?.persona ?? ''), locale: uiLocale(req, req.body?.locale), maxTurns }) });
}));

router.get('/:courseId/qa', handle(async (req, res) => {
  res.json({ data: await listQaSessions(req.user!.id, req.params.courseId) });
}));

export default router;
