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
 * Credits are taken BEFORE the work and given back when it fails (idempotent): when the worker refuses the song, when the job
 * ends as failed, when the browser hung up before the token arrived (only while the job is still queued: a started GPU job cannot
 * be stopped, so its credits stay). Whether the caller can pay is checked first (so nobody who cannot pay wakes the GPU), then
 * whether the worker is up, so a service that is down costs nothing. A song is never stored here: it streams to the worker / provider and is dropped.
 * /capabilities never calls the worker: any request wakes a scaled-to-zero GPU replica and keeps it billed, so what it reports
 * comes from real job traffic (stemsWorker.lastKnownHealth).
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
import { StemsWorkerError, deleteJob, isStemName, jobStatus, lastKnownHealth, openStem, submitJob, workerHealth } from '../services/audioStudio/stemsWorker';
import { CreditLimitError, creditsAreBack, giveBack, spendForStudio, studioBalance, studioCost } from '../services/audioStudio/studioCredits';

const router = Router();
router.use(authenticate, requireApproved);

const byUser = (req: Request) => req.user?.id ?? req.ip ?? 'anon';
const stemsLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 6, message: 'Too many AI stem jobs this hour. Please try again later.', keyGenerator: byUser });
const lyricsLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, message: 'Too many lyrics transcriptions this hour. Please try again later.', keyGenerator: byUser });
const statusLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 400, message: 'Too many requests. Please slow down.', keyGenerator: byUser });
const capabilityLimit = rateLimit({ windowMs: 60 * 1000, max: 30, message: 'Too many requests. Please slow down.', keyGenerator: byUser });

// One submission per user and kind at a time (a double click must not charge twice, and a user cannot hold many big uploads in memory).
// A slot older than SLOT_MAX_MS is treated as free: a request that died in an odd place can never lock a user out for good.
const inFlight = { stems: new Map<string, number>(), lyrics: new Map<string, number>() };
const SLOT_MAX_MS = 6 * 60 * 1000;

const AUDIO_NAME = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|aif|aiff)$/iu;

/** Answers 501 before any upload is read when the helper is not set up (an unconfigured feature must cost nothing, not even memory). */
function requireConfigured(kind: 'stems' | 'lyrics') {
  return (_req: Request, res: Response, next: NextFunction) => {
    if (kind === 'stems' ? !stemsWorkerConfig() : !lyricsProvider()) {
      return res.status(501).json({ code: 'AI_UNAVAILABLE', message: kind === 'stems' ? 'AI stem separation is not available yet.' : 'Automatic lyrics timing is not available yet.' });
    }
    next();
  };
}

/** One request of this kind per user at a time, from before the upload is read until the answer is sent (or the connection ends). */
function oneAtATime(kind: 'stems' | 'lyrics') {
  return (req: Request, res: Response, next: NextFunction) => {
    const userId = req.user!.id;
    // The browser already hung up (while it was being authenticated): nothing to answer, and no 'close' event is left to free a slot.
    if (clientGone(res)) return undefined;
    const since = inFlight[kind].get(userId);
    if (since !== undefined && Date.now() - since < SLOT_MAX_MS) return res.status(429).json({ code: 'ALREADY_RUNNING', message: 'A song is already being sent. Please wait a moment.' });
    inFlight[kind].set(userId, Date.now());
    // Freed when the request ends - unless the handler took the slot over (holdingSlot): it still holds the uploaded song.
    res.once('close', () => { if (!res.locals.slotHeld) inFlight[kind].delete(userId); });
    next();
    return undefined;
  };
}

/** Keeps the user's slot until the handler is really done, even if the browser hung up earlier (the upload is still in memory). */
function holdingSlot(kind: 'stems' | 'lyrics', handler: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    res.locals.slotHeld = true;
    try {
      await handler(req, res);
    } finally {
      inFlight[kind].delete(req.user!.id);
    }
  };
}

/** The browser stopped waiting (closed the tab, timed out): an answer can no longer reach it. */
const clientGone = (res: Response) => res.destroyed || res.socket?.destroyed === true;

function parseUpload(kind: 'stems' | 'lyrics') {
  return (req: Request, res: Response, next: NextFunction) => {
    const limits = audioStudioLimits();
    // The lyrics audio is always a 16 kHz mono 16-bit WAV (32 000 bytes a second): the cap follows the longest allowed recording.
    const maxBytes = kind === 'stems' ? limits.stemsUploadBytes : limits.lyricsMaxMinutes * 60 * 32_000 + 4096;
    const upload = multer({
      storage: multer.memoryStorage(),
      // The text fields are only `consent` and `locale`: no limit on their number or size would let one request fill the memory.
      limits: { fileSize: maxBytes, files: 1, fields: 3, fieldSize: 256, fieldNameSize: 40, parts: 5 },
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
    // Configured, and not known to be down: available. A worker that scaled to zero is woken by the first real job, not by this.
    const known = lastKnownHealth(cfg);
    stems = known && !known.ok ? { available: false, reason: 'WORKER_DOWN', busy: false } : { available: true, reason: null, busy: known?.busy ?? false };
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

router.post('/stems', stemsLimit, requireConfigured('stems'), oneAtATime('stems'), parseUpload('stems'), requireConsent, holdingSlot('stems', async (req: Request, res: Response) => {
  const cfg = stemsWorkerConfig();
  if (!cfg) return res.status(501).json({ code: 'AI_UNAVAILABLE', message: 'AI stem separation is not available yet.' });
  const userId = req.user!.id;
  // Somebody who could not pay anyway must not be able to wake the (billed) GPU: the balance is looked at first, without charging.
  const balance = await studioBalance(userId);
  const cost = studioCost('audio-studio.stems');
  if (!balance.free && balance.totalAvailable < cost) {
    return res.status(429).json({ code: 'CREDITS_EXHAUSTED', message: 'Not enough AI credits.', needed: cost, available: balance.totalAvailable, periodEndsAt: null });
  }
  // Then find out whether the worker is up (waiting for a cold start), so a service that is down never costs anything.
  if (!(await workerHealth(cfg, { wake: true })).ok) return workerFailure(res, new StemsWorkerError('WORKER_DOWN', 'down'));
  if (clientGone(res)) return undefined; // gave up during the (possibly long) wait for a cold GPU: do not charge or queue anything
  let spent: Awaited<ReturnType<typeof spendForStudio>>;
  try {
    spent = await spendForStudio(userId, 'audio-studio.stems');
  } catch (err) {
    if (err instanceof CreditLimitError) return creditsExhausted(res, err);
    throw err;
  }
  let workerId: string | null = null;
  try {
    const file = req.file!;
    workerId = await submitJob(cfg, { buffer: file.buffer, name: file.originalname, mime: file.mimetype || 'application/octet-stream' });
    if (clientGone(res)) {
      // The browser gave up while the song was on its way: nobody will ever get the token. A job still waiting in the queue is
      // cancelled and paid back; one the GPU has already started cannot be stopped, so its credits stay (otherwise "send, then
      // hang up" would be free GPU time).
      const waiting = await jobStatus(cfg, workerId).then((job) => job.status === 'queued').catch(() => false);
      await deleteJob(cfg, workerId);
      if (waiting) await giveBack(spent, 'client left');
      else console.warn(`[audio-studio] user=${userId} hung up after the job had started: credits kept`);
      return;
    }
    const claims: JobClaims = { w: workerId, u: userId, l: spent?.ledgerId ?? null, e: Date.now() + audioStudioLimits().jobTtlMs };
    console.info(`[audio-studio] stem job started user=${userId} credits=${spent?.credits ?? 0}`);
    return res.status(202).json({ data: { token: signJob(claims, cfg.secret), status: 'queued', credits: spent?.credits ?? 0, expiresAt: new Date(claims.e).toISOString() } });
  } catch (err) {
    await giveBack(spent, 'submit failed');
    if (err instanceof StemsWorkerError) return workerFailure(res, err);
    throw err;
  }
}));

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
      // The team paid nothing (no ledger id): nothing to say about credits. If the refund itself errors, the browser is told to
      // ask again (a 503 it treats as a hiccup) instead of being told the job is over.
      const refunded = job.claims.l ? await creditsAreBack(job.claims.l, 'job failed') : false;
      if (job.claims.l && !refunded) return res.status(503).json({ code: 'REFUND_PENDING', message: 'Your credits are being returned. Please try again in a moment.' });
      return res.json({ data: { status: 'failed', error: status.error, refunded } });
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

router.post('/lyrics/transcribe', lyricsLimit, requireConfigured('lyrics'), oneAtATime('lyrics'), parseUpload('lyrics'), requireConsent, holdingSlot('lyrics', async (req: Request, res: Response) => {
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
    const result = await transcribeWithWordTimes(provider, wav, locale, fetch, seconds);
    if (clientGone(res)) { await giveBack(spent, 'client left'); return; }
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
}));

export default router;
