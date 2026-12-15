/**
 * Express router mounted at `/api/exam-proctoring/evidence` (see server.ts, BEFORE the exam-proctoring router) - the camera
 * frames kept with a proctoring violation.
 * Endpoints:
 *   POST   /frames/:submissionToken       candidate (opaque token, no account): add one frame - multipart `frame` + type, reason?, confidence?, detectedAt?
 *   GET    /submissions/:submissionId     exam owner / SUPER_ADMIN / MANAGER: list the frames' metadata (no storage keys)
 *   GET    /items/:evidenceId/url         same people: a 5 minute signed link to one frame (never cached)
 *   DELETE /submissions/:submissionId     same people: delete every frame of one attempt
 * Logic, limits and access rules: services/examEvidence/. A candidate can only add; reading is for the owner and admins.
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { evidenceUploadFieldsSchema } from '../schemas/examEvidenceSchemas';
import {
  EVIDENCE_UPLOAD_LIMIT_BYTES,
  EvidenceError,
  assertAcceptingFrames,
  deleteSubmissionEvidence,
  getEvidenceDownload,
  listSubmissionEvidence,
  recordEvidence,
} from '../services/examEvidence';

const router = Router();

// Keyed per attempt token (a whole classroom shares one IP). Real use is a handful of frames per exam; this only stops a loop.
const frameRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  message: 'Too many pictures. Please try again shortly.',
  keyGenerator: (req) => `evf:${req.params.submissionToken ?? ''}:${req.ip}`,
});
// The per-token key above is free for a caller to change (any string is a "token"); this one is per IP: wide enough for an exam
// hall behind one address (100 students x a handful of frames each in 10 min), a ceiling against spraying made-up tokens.
const frameIpRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 1500,
  message: 'Too many pictures. Please try again shortly.',
  keyGenerator: (req) => `evfip:${req.ip}`,
});
const reviewRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many requests. Please slow down.',
  keyGenerator: (req) => `evr:${req.user?.id ?? req.ip}`,
});

const frameUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: EVIDENCE_UPLOAD_LIMIT_BYTES, files: 1, fields: 6, fieldSize: 200 },
});

/** Refuses a frame that cannot be stored (switch off, no consent, exam over...) BEFORE the body is read into memory. */
async function gateFrame(req: Request, res: Response, next: NextFunction) {
  try {
    await assertAcceptingFrames(req.params.submissionToken);
    next();
  } catch (err) {
    if (err instanceof EvidenceError) return res.status(err.status).json({ code: err.code, message: err.message });
    next(err);
  }
}

function receiveFrame(req: Request, res: Response, next: NextFunction) {
  frameUpload.single('frame')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ code: 'TOO_LARGE', message: 'The picture is too large.' });
    return res.status(400).json({ code: 'BAD_UPLOAD', message: 'The upload could not be read.' });
  });
}

function fail(err: unknown, res: Response) {
  if (err instanceof EvidenceError) return res.status(err.status).json({ code: err.code, message: err.message });
  throw err;
}

router.post('/frames/:submissionToken', frameIpRateLimit, frameRateLimit, gateFrame, receiveFrame, async (req: Request, res: Response) => {
  const fields = evidenceUploadFieldsSchema.safeParse(req.body);
  if (!fields.success) return res.status(400).json({ errors: fields.error.issues });
  if (!req.file) return res.status(400).json({ code: 'NO_FRAME', message: 'No picture was sent.' });
  try {
    const saved = await recordEvidence(req.params.submissionToken, {
      type: fields.data.type,
      image: req.file.buffer,
      reason: fields.data.reason,
      confidence: fields.data.confidence === undefined ? undefined : Math.round(fields.data.confidence * 100) / 100,
      clientDetectedAt: fields.data.detectedAt ? new Date(fields.data.detectedAt) : undefined,
    });
    res.status(201).json({ data: { id: saved.id, capturedAt: saved.capturedAt } });
  } catch (err) {
    fail(err, res);
  }
});

router.get('/submissions/:submissionId', authenticate, requireApproved, reviewRateLimit, async (req: Request, res: Response) => {
  try {
    res.json({ data: await listSubmissionEvidence(req.user!.id, req.params.submissionId) });
  } catch (err) {
    fail(err, res);
  }
});

router.get('/items/:evidenceId/url', authenticate, requireApproved, reviewRateLimit, async (req: Request, res: Response) => {
  try {
    const link = await getEvidenceDownload(req.user!.id, req.params.evidenceId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: link });
  } catch (err) {
    fail(err, res);
  }
});

router.delete('/submissions/:submissionId', authenticate, requireApproved, reviewRateLimit, async (req: Request, res: Response) => {
  try {
    res.json({ data: { deleted: await deleteSubmissionEvidence(req.user!.id, req.params.submissionId) } });
  } catch (err) {
    fail(err, res);
  }
});

export default router;
