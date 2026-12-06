/**
 * Express router mounted at `/api/audio-studio` (see server.ts): the two server-side AI helpers of the Audio & Karaoke Studio.
 * The studio itself (pitch, stems, karaoke, vocal booth) is free and runs in the browser; these cost credits and are OFF until
 * the owner configures the worker / provider (services/audioStudio/config.ts), so each answers 501 AI_UNAVAILABLE when unset.
 *   GET    /capabilities              what is available now, what it costs, and the caller's credits
 *   POST   /stems                     (multipart: audio, consent=true) start AI stem separation -> { token }
 *   GET    /stems/:token              progress of that job; a job that FAILED gives the credits back
 *   GET    /stems/:token/files/:name  one finished stem (FLAC), streamed from the worker
 *   DELETE /stems/:token              the browser has all stems: free the worker's copy
 *   POST   /lyrics/transcribe         (multipart: audio = 16 kHz mono WAV, consent=true, locale?) -> words with times
 * Credits are taken BEFORE the work and given back whenever it fails (idempotent). The worker being down is checked first,
 * so then nothing is charged. A song is never stored here: it streams to the worker / provider and is dropped.
 * Logic: services/audioStudio/. Credits: services/aiCredits/.
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import type { ReadableStream as WebReadableStream } from 'stream/web';
import { authenticate, requireApproved } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { multerErrorHandler } from '../middleware/productUploads';
import { AzureSpeechError } from '../services/ai/azureSpeechService';
import { parseWav, toCanonicalWav } from '../services/ai/azureSttService';
import { audioStudioLimits, lyricsProvider, stemsWorkerConfig, type StemsWorkerConfig } from '../services/audioStudio/config';
import { signJob, verifyJob, type JobClaims } from '../services/audioStudio/jobToken';
import { LyricsProviderError, transcribeWithWordTimes } from '../services/audioStudio/lyricsProviders';
import { StemsWorkerError, deleteJob, isStemName, jobStatus, openStem, submitJob, workerHealth } from '../services/audioStudio/stemsWorker';
import { CreditLimitError, creditsAreBack, giveBack, spendForStudio, studioBalance, studioCost } from '../services/audioStudio/studioCredits';

const router = Router();
router.use(authenticate, requireApproved);

const byUser = (req: Request) => req.user?.id ?? req.ip ?? 'anon';
const stemsLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 6, message: 'Too many AI stem jobs this hour. Please try again later.', keyGenerator: byUser });
const lyricsLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, message: 'Too many lyrics transcriptions this hour. Please try again later.', keyGenerator: byUser });
const statusLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 400, message: 'Too many requests. Please slow down.', keyGenerator: byUser });
const capabilityLimit = rateLimit({ windowMs: 60 * 1000, max: 30, message: 'Too many requests. Please slow down.', keyGenerator: byUser });

// One stem submission per user at a time (a double click must not charge twice).
const submitting = new Set<string>();

const AUDIO_NAME = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|aif|aiff)$/iu;

function parseUpload(kind: 'stems' | 'lyrics') {
  return (req: Request, res: Response, next: NextFunction) => {
    const limits = audioStudioLimits();
    // The lyrics audio is always a 16 kHz mono 16-bit WAV (32 000 bytes a second): the cap follows the longest allowed recording.
    const maxBytes = kind === 'stems' ? limits.stemsUploadBytes : limits.lyricsMaxMinutes * 60 * 32_000 + 4096;
    const upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: maxBytes, files: 1 },
      fileFilter: (_req, file, cb) => (file.mimetype.startsWith('audio/') || AUDIO_NAME.test(file.originalname) ? cb(null, true) : cb(new Error('Choose an audio file.'))),
    });
    upload.single('audio')(req, res, (err: unknown) => multerErrorHandler(req, res, err, () => {
      if (!req.file) return res.status(400).json({ code: 'NO_AUDIO', message: 'Choose an audio file first.' });
      next();
    }));
  };
}

function requireConsent(req: Request, res: Response, next: NextFunction) {
  if (String(req.body?.consent) !== 'true') return res.status(400).json({ code: 'CONSENT_REQUIRED', message: 'Confirm that you may use this recording and that it is sent to the AI service.' });
  next();
}

function creditsExhausted(res: Response, err: CreditLimitError) {
  return res.status(429).json({ code: err.code, message: err.message, needed: err.needed, available: err.available, periodEndsAt: err.periodEndsAt?.toISOString() ?? null });
}

function workerFailure(res: Response, err: StemsWorkerError) {
  switch (err.code) {
    case 'WORKER_DOWN': return res.status(503).json({ code: 'WORKER_DOWN', message: 'The AI stem service is not available right now. Nothing was charged.' });
    case 'WORKER_BUSY': return res.status(503).json({ code: 'WORKER_BUSY', message: 'The AI stem service is busy. Try again in a few minutes. Nothing was charged.' });
    case 'TOO_LONG': return res.status(422).json({ code: 'TOO_LONG', message: 'This song is too long for AI stem separation.' });
    case 'TOO_BIG': return res.status(413).json({ code: 'TOO_BIG', message: 'This file is too large for AI stem separation.' });
    case 'UNREADABLE': return res.status(422).json({ code: 'UNREADABLE', message: 'This file could not be read as audio.' });
    case 'NOT_READY': return res.status(409).json({ code: 'STEM_NOT_READY', message: 'The stems are not finished yet.' });
    case 'NOT_FOUND': return res.status(410).json({ code: 'JOB_EXPIRED', message: 'These results are no longer available.' });
    default: return res.status(502).json({ code: 'FAILED', message: 'The AI stem service could not finish. Nothing was charged.' });
  }
}

router.get('/capabilities', capabilityLimit, async (req: Request, res: Response) => {
  const limits = audioStudioLimits();
  const cfg = stemsWorkerConfig();
  let stems: { available: boolean; reason: 'NOT_CONFIGURED' | 'WORKER_DOWN' | null; busy: boolean };
  if (!cfg) {
    stems = { available: false, reason: 'NOT_CONFIGURED', busy: false };
  } else {
    const health = await workerHealth(cfg);
    stems = health.ok ? { available: true, reason: null, busy: health.busy } : { available: false, reason: 'WORKER_DOWN', busy: false };
  }
  const provider = lyricsProvider();
  const balance = await studioBalance(req.user!.id);
  res.json({
    data: {
      stems: { ...stems, credits: studioCost('audio-studio.stems'), maxMinutes: limits.stemsMaxMinutes, maxUploadMb: Math.round(limits.stemsUploadBytes / (1024 * 1024)) },
      lyrics: { available: provider !== null, reason: provider ? null : 'NOT_CONFIGURED', credits: studioCost('audio-studio.lyrics'), maxMinutes: limits.lyricsMaxMinutes },
      balance,
    },
  });
});

router.post('/stems', stemsLimit, parseUpload('stems'), requireConsent, async (req: Request, res: Response) => {
  const cfg = stemsWorkerConfig();
  if (!cfg) return res.status(501).json({ code: 'AI_UNAVAILABLE', message: 'AI stem separation is not available yet.' });
  const userId = req.user!.id;
  if (submitting.has(userId)) return res.status(429).json({ code: 'ALREADY_RUNNING', message: 'A song is already being sent. Please wait a moment.' });
  submitting.add(userId);
  try {
    // First find out whether the worker is up, so a service that is down never costs anything.
    if (!(await workerHealth(cfg)).ok) return workerFailure(res, new StemsWorkerError('WORKER_DOWN', 'down'));
    let spent: Awaited<ReturnType<typeof spendForStudio>>;
    try {
      spent = await spendForStudio(userId, 'audio-studio.stems');
    } catch (err) {
      if (err instanceof CreditLimitError) return creditsExhausted(res, err);
      throw err;
    }
    try {
      const file = req.file!;
      const workerId = await submitJob(cfg, { buffer: file.buffer, name: file.originalname, mime: file.mimetype || 'application/octet-stream' });
      const claims: JobClaims = { w: workerId, u: userId, l: spent?.ledgerId ?? null, e: Date.now() + audioStudioLimits().jobTtlMs };
      console.info(`[audio-studio] stem job started user=${userId} credits=${spent?.credits ?? 0}`);
      return res.status(202).json({ data: { token: signJob(claims, cfg.secret), status: 'queued', credits: spent?.credits ?? 0, expiresAt: new Date(claims.e).toISOString() } });
    } catch (err) {
      await giveBack(spent, 'submit failed');
      if (err instanceof StemsWorkerError) return workerFailure(res, err);
      throw err;
    }
  } finally {
    submitting.delete(userId);
  }
});

/** The caller's job: a genuine token that belongs to this user, plus the worker config. Sends the error answer itself otherwise. */
function ownJob(req: Request, res: Response): { cfg: StemsWorkerConfig; claims: JobClaims } | null {
  const cfg = stemsWorkerConfig();
  if (!cfg) { res.status(501).json({ code: 'AI_UNAVAILABLE', message: 'AI stem separation is not available yet.' }); return null; }
  const claims = verifyJob(String(req.params.token ?? ''), cfg.secret);
  // The same answer for a forged, expired or somebody else's token: nothing tells them apart.
  if (!claims || claims.u !== req.user!.id) { res.status(404).json({ code: 'JOB_NOT_FOUND', message: 'This job was not found.' }); return null; }
  return { cfg, claims };
}

router.get('/stems/:token', statusLimit, async (req: Request, res: Response) => {
  const job = ownJob(req, res);
  if (!job) return;
  try {
    const status = await jobStatus(job.cfg, job.claims.w);
    if (status.status === 'failed') {
      // The worker says it could not make the stems: the credits go back (once, whatever number of times this is asked).
      return res.json({ data: { status: 'failed', error: status.error, refunded: await creditsAreBack(job.claims.l, 'job failed') } });
    }
    return res.json({ data: { status: status.status, progress: status.progress, stems: status.stems, expiresAt: new Date(job.claims.e).toISOString() } });
  } catch (err) {
    if (err instanceof StemsWorkerError) return workerFailure(res, err);
    throw err;
  }
});

router.get('/stems/:token/files/:name', statusLimit, async (req: Request, res: Response) => {
  const job = ownJob(req, res);
  if (!job) return;
  const name = String(req.params.name ?? '');
  if (!isStemName(name)) return res.status(404).json({ code: 'STEM_NOT_FOUND', message: 'Unknown stem.' });
  try {
    const stem = await openStem(job.cfg, job.claims.w, name);
    res.setHeader('Content-Type', stem.mime);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.flac"`);
    if (stem.length) res.setHeader('Content-Length', String(stem.length));
    await pipeline(Readable.fromWeb(stem.body as WebReadableStream<Uint8Array>), res);
  } catch (err) {
    // Once the stream has started the status line is gone: just end the connection.
    if (res.headersSent) { res.destroy(); return; }
    if (err instanceof StemsWorkerError) return workerFailure(res, err);
    throw err;
  }
});

router.delete('/stems/:token', statusLimit, async (req: Request, res: Response) => {
  const job = ownJob(req, res);
  if (!job) return;
  await deleteJob(job.cfg, job.claims.w);
  res.status(204).end();
});

router.post('/lyrics/transcribe', lyricsLimit, parseUpload('lyrics'), requireConsent, async (req: Request, res: Response) => {
  const provider = lyricsProvider();
  if (!provider) return res.status(501).json({ code: 'AI_UNAVAILABLE', message: 'Automatic lyrics timing is not available yet.' });
  let wav: Buffer;
  let seconds: number;
  try {
    const info = parseWav(req.file!.buffer);
    // The audio that is sent on is rebuilt from the validated samples, so what is measured here is what is processed.
    wav = toCanonicalWav(info.pcm);
    seconds = info.seconds;
  } catch (err) {
    if (err instanceof AzureSpeechError) return res.status(400).json({ code: 'INVALID_AUDIO', message: err.message });
    throw err;
  }
  if (seconds > audioStudioLimits().lyricsMaxMinutes * 60) return res.status(422).json({ code: 'TOO_LONG', message: 'This recording is too long for automatic lyrics timing.' });
  const locale = typeof req.body?.locale === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/u.test(req.body.locale) ? (req.body.locale as string) : null;

  let spent: Awaited<ReturnType<typeof spendForStudio>>;
  try {
    spent = await spendForStudio(req.user!.id, 'audio-studio.lyrics');
  } catch (err) {
    if (err instanceof CreditLimitError) return creditsExhausted(res, err);
    throw err;
  }
  try {
    const result = await transcribeWithWordTimes(provider, wav, locale);
    return res.json({ data: { provider: result.provider, seconds, words: result.words, credits: spent?.credits ?? 0 } });
  } catch (err) {
    await giveBack(spent, 'transcription failed');
    if (err instanceof LyricsProviderError) {
      return err.code === 'NO_SPEECH'
        ? res.status(422).json({ code: 'NO_SPEECH', message: err.message })
        : res.status(502).json({ code: 'PROVIDER_FAILED', message: `${err.message} Nothing was charged.` });
    }
    throw err;
  }
});

export default router;
