/**
 * Express router mounted at `/api/live-avatar` (see server.ts).
 * Endpoints:
 *   GET  /config   — is the avatar configured, idle/session limits
 *   POST /session  — mints a short-lived Simli session token (key stays server-side)
 *   POST /speech   — Azure Speech -> raw 16 kHz 16-bit mono PCM for the avatar
 *
 * Closed test: every route needs a login AND an internal admin tier. Simli
 * and Azure Speech both bill per use, so this must not be reachable by
 * ordinary accounts until pricing/entitlements are decided.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requireAdminRole } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { AzureSpeechError, isTtsConfigured, synthesizeSpeech } from '../services/ai/azureSpeechService';
import { AVATAR_MAX_IDLE_SECONDS, AVATAR_MAX_SESSION_SECONDS, SimliError, createAvatarSession, isSimliConfigured } from '../services/liveAvatar/simliSession';
import { AZURE_SPEECH_VOICE, AZURE_SPEECH_VOICE_EN } from '../utils/env';

const router = Router();

// Simli's only supported input: 16 kHz, 16-bit, mono PCM, no header.
const AVATAR_PCM_FORMAT = 'raw-16khz-16bit-mono-pcm';
// One lesson utterance, not a whole narration — keeps a single call cheap.
const MAX_AVATAR_SPEECH_CHARS = 1500;

const guard = [authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER')];
const byUser = (req: Request) => req.user?.id ?? req.ip ?? 'unknown';

const sessionRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: 'Too many avatar sessions. Please wait a few minutes.',
  keyGenerator: byUser,
});
const speechRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 120,
  message: 'Too many avatar speech requests. Please wait a few minutes.',
  keyGenerator: byUser,
});

router.get('/config', ...guard, (_req: Request, res: Response) => {
  res.json({
    data: {
      videoAvailable: isSimliConfigured(),
      speechAvailable: isTtsConfigured(),
      maxIdleSeconds: AVATAR_MAX_IDLE_SECONDS,
      maxSessionSeconds: AVATAR_MAX_SESSION_SECONDS,
    },
  });
});

router.post('/session', ...guard, sessionRateLimit, async (_req: Request, res: Response) => {
  try {
    const session = await createAvatarSession();
    res.json({ data: session });
  } catch (err) {
    if (err instanceof SimliError) return res.status(err.status).json({ message: err.message });
    throw err;
  }
});

const speechSchema = z.object({
  text: z.string().trim().min(1).max(MAX_AVATAR_SPEECH_CHARS),
  lang: z.enum(['ka', 'en']).default('ka'),
});

// "ka-GE-EkaNeural" -> locale "ka-GE" (same derivation the book narration uses).
function localeOf(voiceShortName: string): string {
  return voiceShortName.split('-').slice(0, 2).join('-');
}

router.post('/speech', ...guard, speechRateLimit, async (req: Request, res: Response) => {
  if (!isTtsConfigured()) {
    return res.status(501).json({ message: 'Text-to-speech is not configured yet (AZURE_SPEECH_KEY/AZURE_SPEECH_REGION).' });
  }
  const parsed = speechSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });

  const voiceShortName = parsed.data.lang === 'en' ? AZURE_SPEECH_VOICE_EN : AZURE_SPEECH_VOICE;
  try {
    const pcm = await synthesizeSpeech({
      text: parsed.data.text,
      voiceShortName,
      voiceLocale: localeOf(voiceShortName),
      speed: 1,
      outputFormat: AVATAR_PCM_FORMAT,
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.send(pcm);
  } catch (err) {
    if (err instanceof AzureSpeechError) return res.status(err.status).json({ message: err.message });
    throw err;
  }
});

export default router;
