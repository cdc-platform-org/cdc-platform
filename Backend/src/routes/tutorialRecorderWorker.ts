/**
 * Express router mounted at `/api/video-tutorials/recorder` (see server.ts): the side of the tutorial recorder job
 * (workers/tutorial-recorder). Not for browsers: every call needs `Authorization: Bearer <TUTORIAL_RECORDER_WORKER_KEY>`.
 *   POST /claim                 { protocol? } -> 200 { job: { id, storyboard, languages, scripts? } } (now 'recording') | 204 nothing
 *                               waits. scripts = the admin-approved steps per language; a job that has them goes only to a recorder
 *                               sending protocol 2 (an older image would write its own words), see recorderJobs.ts claimNext.
 *   POST /jobs/:id/results      multipart: language, video (MP4), srt, cover -> stored, kept for the admin's review (not public)
 *   POST /jobs/:id/finish       { ok, error? } -> 'review' (has videos) or 'failed'
 * Queue logic: services/videoTutorials/recorderJobs.ts. The admin side: routes/admin/adminTutorialRecorder.ts.
 */
import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import multer from 'multer';
import { z } from 'zod';
import { rateLimit } from '../middleware/rateLimit';
import { isTutorialLanguage } from '../services/videoTutorials/plan';
import { RECORDING_MAX_MB, recordingUpload, storeRecording } from '../services/videoTutorials/recordingFiles';
import { addResult, claimNext, finishJob, listJobs, updateJobs } from '../services/videoTutorials/recorderJobs';

const router = Router();
const sha = (s: string) => crypto.createHash('sha256').update(s).digest();

/** Constant-time check of the worker key; without a configured key (at least 32 characters) the whole router is off. */
export function workerKeyMatches(header: string | undefined, key: string | undefined): boolean {
  if (!key || key.length < 32) return false;
  const given = /^Bearer (.+)$/.exec(header ?? '')?.[1];
  return !!given && crypto.timingSafeEqual(sha(given), sha(key));
}

router.use(rateLimit({ windowMs: 60 * 1000, max: 60, message: 'Too many requests.' }));
router.use((req: Request, res: Response, next: NextFunction) => {
  if (!process.env.TUTORIAL_RECORDER_WORKER_KEY) return res.status(503).json({ message: 'The recorder is not configured.' });
  if (!workerKeyMatches(req.headers.authorization, process.env.TUTORIAL_RECORDER_WORKER_KEY)) return res.status(401).json({ message: 'Unauthorized.' });
  next();
});

router.post('/claim', async (req: Request, res: Response) => {
  // An older recorder posts no body: protocol 1.
  const protocol = Number.isInteger(req.body?.protocol) ? Number(req.body.protocol) : 1;
  const job = await updateJobs((jobs) => {
    const { jobs: next, job: claimed } = claimNext(jobs, Date.now(), protocol);
    return { jobs: next, value: claimed };
  });
  if (!job) return res.status(204).end();
  res.json({ job: { id: job.id, storyboard: job.storyboard, languages: job.languages, ...(job.scripts ? { scripts: job.scripts } : {}) } });
});

const JOB_ID = /^rec_[0-9a-f]{16}$/;

router.post('/jobs/:id/results',
  (req: Request, res: Response, next: NextFunction) => recordingUpload(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: `A file exceeds ${RECORDING_MAX_MB} MB.` });
    return res.status(400).json({ message: 'The upload could not be read.' });
  }),
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const language = req.body?.language;
    if (!JOB_ID.test(id) || !isTutorialLanguage(language)) return res.status(400).json({ message: 'Invalid request.' });
    // Checked before anything is stored, so a stray upload costs no storage.
    const job = (await listJobs()).find((j) => j.id === id);
    if (!job || job.status !== 'recording' || !job.languages.includes(language)) return res.status(409).json({ message: 'This job does not take this video.' });
    const stored = await storeRecording(req.files as Record<string, Express.Multer.File[]> | undefined, language);
    if (!stored.ok) return res.status(400).json({ message: stored.message });
    const error = await updateJobs((jobs) => {
      const r = addResult(jobs, id, language, stored.result);
      return { jobs: r.jobs, value: r.error };
    });
    if (error) return res.status(409).json({ message: error });
    res.status(201).json({ ok: true });
  });

const finishBody = z.object({ ok: z.boolean(), error: z.string().max(2000).optional() });

router.post('/jobs/:id/finish', async (req: Request, res: Response) => {
  const parsed = finishBody.safeParse(req.body ?? {});
  if (!JOB_ID.test(req.params.id) || !parsed.success) return res.status(400).json({ message: 'Invalid request.' });
  const error = await updateJobs((jobs) => {
    const r = finishJob(jobs, req.params.id, parsed.data, Date.now());
    return { jobs: r.jobs, value: r.error };
  });
  if (error) return res.status(409).json({ message: error });
  res.json({ ok: true });
});

export default router;
