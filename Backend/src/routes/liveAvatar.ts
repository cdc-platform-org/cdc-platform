/**
 * Express router mounted at `/api/live-avatar` (see server.ts).
 * Endpoints:
 *   GET  /config                 — availability, session timing, today's usage + limits
 *   POST /session                — checks the daily video limit, then mints a short-lived Simli token
 *   POST /session/:id/heartbeat  — keeps the metered video session alive; tells the browser when to hang up
 *   POST /session/:id/end        — closes the session (idempotent)
 *   POST /speech                 — Azure Speech TTS -> raw 16 kHz 16-bit mono PCM (any Aia language, normal/slow)
 *   POST /stt                    — one short WAV voice clip -> recognised text (Azure Speech)
 *
 * Closed test: every route needs a login AND an internal admin tier
 * (middleware/liveAvatarAccess.ts). Simli, Azure Speech and the LLM all bill
 * per use. Every paid call is metered per user per day and the daily limits
 * (config/languageTeacher/limits.ts) are enforced HERE — a hit answers 429 with
 * `code` + `suggest` (see services/liveAvatar/httpErrors.ts); the UI only reacts.
 */
import express, { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { byUser, liveAvatarGuard as guard } from '../middleware/liveAvatarAccess';
import { AzureSpeechError, isTtsConfigured, synthesizeSpeech } from '../services/ai/azureSpeechService';
import { parseWav, recognizeShortAudio, toCanonicalWav } from '../services/ai/azureSttService';
import { AVATAR_MAX_IDLE_SECONDS, AVATAR_MAX_SESSION_SECONDS, createAvatarSession, isSimliConfigured } from '../services/liveAvatar/simliSession';
import { respondWithKnownError } from '../services/liveAvatar/httpErrors';
import { assertUnderCostCap, getUsageSnapshot, recordUsage, reserveTtsChars } from '../services/liveAvatar/usageLedger';
import { geminiTtsLedgerChars, ttsBillableChars } from '../services/liveAvatar/usageCost';
import { isGeminiTtsConfigured } from '../services/ai/geminiTtsService';
import { geminiSpeechWav, transcodeWav } from '../services/ai/geminiSpeech';
import { GEMINI_TTS_LIVE_MODEL } from '../services/ai/geminiTtsVoices';
import { discardVideoSession, endVideoSession, heartbeatVideoSession, settleStaleSessions, startVideoSession } from '../services/liveAvatar/videoSessions';
import { LANGUAGE_TEACHER_LIMITS as LIMITS, getSpeechVoice, getTargetLanguage, voiceLocale } from '../config/languageTeacher';
import { attemptIdSchema, endSessionSchema, speechSchema, sttQuerySchema } from '../schemas/languageTeacherSchemas';

const router = Router();

// Simli's only supported input: 16 kHz, 16-bit, mono PCM, no header.
const AVATAR_PCM_FORMAT = 'raw-16khz-16bit-mono-pcm';
// 16 kHz * 2 bytes * the clip ceiling, plus the WAV header and a little slack.
const STT_MAX_BYTES = LIMITS.sttMaxClipSeconds * 32_000 + 4096;
// Fallback tempo for the "slow" setting on a language that is not a practice target.
const DEFAULT_SLOW_SPEED = 0.8;

const sessionRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many avatar sessions. Please wait a few minutes.', keyGenerator: byUser });
const speechRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 120, message: 'Too many avatar speech requests. Please wait a few minutes.', keyGenerator: byUser });
const heartbeatRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 120, message: 'Too many heartbeats.', keyGenerator: byUser });
const sttRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, message: 'Too many recordings. Please wait a few minutes.', keyGenerator: byUser });

router.get('/config', ...guard, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  await settleStaleSessions(userId);
  res.json({
    data: {
      videoAvailable: isSimliConfigured(),
      // Azure Speech: it also gates the microphone (STT). Georgian TTS is Gemini, checked per request in POST /speech.
      speechAvailable: isTtsConfigured(),
      maxIdleSeconds: AVATAR_MAX_IDLE_SECONDS,
      maxSessionSeconds: AVATAR_MAX_SESSION_SECONDS,
      heartbeatSeconds: LIMITS.videoHeartbeatSeconds,
      usage: await getUsageSnapshot(userId),
    },
  });
});

router.post('/session', ...guard, sessionRateLimit, async (req: Request, res: Response) => {
  if (!isSimliConfigured()) return res.status(501).json({ message: 'Live avatar is not configured (SIMLI_API_KEY/SIMLI_FACE_ID missing).' });
  const userId = req.user!.id;
  try {
    // Limits first: no Simli token is minted for a user who has no video minutes left.
    const started = await startVideoSession(userId);
    try {
      const session = await createAvatarSession(started.maxSeconds);
      return res.json({ data: { ...session, sessionId: started.sessionId, heartbeatSeconds: LIMITS.videoHeartbeatSeconds } });
    } catch (err) {
      // No token was minted, so nothing can be streaming: give the reservation back in full.
      await discardVideoSession(userId, started.sessionId).catch(() => undefined);
      throw err;
    }
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

router.post('/session/:id/heartbeat', ...guard, heartbeatRateLimit, async (req: Request, res: Response) => {
  const id = attemptIdSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ message: 'Invalid session id.' });
  try {
    res.json({ data: await heartbeatVideoSession(req.user!.id, id.data) });
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

router.post('/session/:id/end', ...guard, heartbeatRateLimit, async (req: Request, res: Response) => {
  const id = attemptIdSchema.safeParse(req.params.id);
  const body = endSessionSchema.safeParse(req.body ?? {});
  if (!id.success || !body.success) return res.status(400).json({ message: 'Invalid request.' });
  try {
    await endVideoSession(req.user!.id, id.data, body.data.reason);
    res.json({ data: { usage: await getUsageSnapshot(req.user!.id) } });
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

router.post('/speech', ...guard, speechRateLimit, async (req: Request, res: Response) => {
  const parsed = speechSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { text, lang, speed } = parsed.data;
  // Georgian is spoken by Gemini TTS only (owner rule 2026-12-19), never by the Azure voice, also when Gemini is missing.
  const gemini = lang === 'ka';
  if (gemini ? !isGeminiTtsConfigured() : !isTtsConfigured()) {
    return res.status(501).json({ message: gemini ? 'Georgian speech uses Gemini TTS only, and it is not configured yet (GEMINI_API_KEY).' : 'Text-to-speech is not configured yet (AZURE_SPEECH_KEY/AZURE_SPEECH_REGION).' });
  }

  const tempo = speed === 'slow' ? getTargetLanguage(lang)?.slowSpeed ?? DEFAULT_SLOW_SPEED : 1;
  try {
    // Reserve the characters (and refuse past the daily TTS limit / cost cap) BEFORE paying the provider.
    const release = await reserveTtsChars(req.user!.id, gemini ? geminiTtsLedgerChars(text) : ttsBillableChars(text));
    let pcm: Buffer;
    try {
      if (gemini) {
        // The live model (Flash-Lite by default) answers fast enough for a conversation; ffmpeg makes Simli's 16 kHz PCM and the slow tempo.
        pcm = await transcodeWav(await geminiSpeechWav({ text, blockKey: 'live-avatar', model: GEMINI_TTS_LIVE_MODEL }), { to: 'pcm16k', tempo });
      } else {
        const voiceShortName = getSpeechVoice(lang) as string; // lang was validated against the registry
        pcm = await synthesizeSpeech({ text, voiceShortName, voiceLocale: voiceLocale(voiceShortName), speed: tempo, outputFormat: AVATAR_PCM_FORMAT });
      }
    } catch (err) {
      await release().catch(() => undefined);
      throw err;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.send(pcm);
  } catch (err) {
    if (respondWithKnownError(res, err)) return;
    throw err;
  }
});

router.post(
  '/stt',
  ...guard,
  sttRateLimit,
  express.raw({ type: ['audio/wav', 'audio/x-wav', 'audio/wave', 'application/octet-stream'], limit: STT_MAX_BYTES }),
  async (req: Request, res: Response) => {
    if (!isTtsConfigured()) return res.status(501).json({ message: 'Speech recognition is not configured yet (AZURE_SPEECH_KEY/AZURE_SPEECH_REGION).' });
    const query = sttQuerySchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ errors: query.error.issues });
    const wav = req.body as unknown;
    if (!Buffer.isBuffer(wav) || wav.length === 0) return res.status(415).json({ message: 'Send the recording as audio/wav.' });

    const userId = req.user!.id;
    try {
      const { seconds, pcm } = parseWav(wav);
      if (seconds > LIMITS.sttMaxClipSeconds + 0.5) throw new AzureSpeechError(`Recording is too long (max ${LIMITS.sttMaxClipSeconds} seconds).`, 400);
      await assertUnderCostCap(userId);
      const voice = getSpeechVoice(query.data.lang) as string;
      // Only the validated PCM goes to Azure (rebuilt header), so what is billed is what was measured.
      const { text } = await recognizeShortAudio({ wav: toCanonicalWav(pcm), locale: voiceLocale(voice) });
      // Azure bills the audio it processed, recognised or not.
      await recordUsage(userId, { sttSeconds: Math.max(1, Math.ceil(seconds)) });
      res.json({ data: { text } });
    } catch (err) {
      if (respondWithKnownError(res, err)) return;
      throw err;
    }
  }
);

export default router;
