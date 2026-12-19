/**
 * Express router mounted at `/api/tts` (see server.ts).
 * Endpoints:
 *   GET  /voices        Media Studio voice list: Azure voices for every language except Georgian, which offers the Gemini voices
 *   POST /synthesize    Media Studio narration (MP3). Georgian -> Gemini TTS, the rest -> Azure Speech
 *   POST /read-aloud    Georgian read-aloud for signed-in users (blog, forum, course tutor, SmartReader): Gemini TTS, MP3, cached, daily cap
 * Owner rule (2026-12-19): Georgian is spoken by Gemini TTS only, never Azure, also when Gemini is missing (501 then).
 * The Gemini calls and the cache live in services/ai/geminiTtsService.ts and geminiSpeech.ts; non-Georgian read-aloud stays on the
 * Next proxy Frontend/pages/api/tts.ts.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { requireDigitalToolAccess } from '../services/marketplace/digitalToolAccessService';
import { isTtsConfigured, listVoices, synthesizeSpeech, AzureSpeechError, MAX_TTS_TEXT_LENGTH, TtsVoice } from '../services/ai/azureSpeechService';
import { GeminiTtsError, MAX_GEMINI_TTS_TEXT, isGeminiTtsConfigured, synthesizeGeminiSpeech } from '../services/ai/geminiTtsService';
import { geminiSpeechWav, transcodeWav } from '../services/ai/geminiSpeech';
import { DEFAULT_NARRATION_VOICE, GEMINI_TTS_LIVE_MODEL, NARRATION_VOICE_IDS, resolveNarrationVoice } from '../services/ai/geminiTtsVoices';

const router = Router();

const GEMINI_ONLY_MESSAGE = 'Georgian speech uses Gemini TTS only, and it is not configured yet (GEMINI_API_KEY).';
const NOT_CONFIGURED = 'Text-to-speech is not configured yet (AZURE_SPEECH_KEY/AZURE_SPEECH_REGION).';
/** Georgian Media Studio text: several Gemini calls in a row must finish inside one HTTP request (Pro took 8-13 s per short line). */
export const MAX_GEORGIAN_STUDIO_TEXT = 3000;
const GEMINI_VOICE_PREFIX = 'gemini-';
const GEMINI_VOICE_GENDER: Record<string, string> = { Aoede: 'Female', Kore: 'Female', Sulafat: 'Female', Charon: 'Male' };

const isGeorgian = (locale: string, voice: string) => /^ka(-|$)/i.test(locale) || voice.startsWith(GEMINI_VOICE_PREFIX) || /^ka-/i.test(voice);
const geminiVoices = (): TtsVoice[] =>
  NARRATION_VOICE_IDS.map((id) => ({ shortName: `${GEMINI_VOICE_PREFIX}${id}`, locale: 'ka-GE', displayName: `${id} (Gemini)`, localName: id, gender: GEMINI_VOICE_GENDER[id] ?? 'Female', styles: [] }));

function sendError(res: Response, err: unknown): boolean {
  if (err instanceof AzureSpeechError || err instanceof GeminiTtsError) {
    res.status(err.status).json({ message: err.message });
    return true;
  }
  return false;
}

// Every Media Studio route is authenticated: both providers bill per use, so they must never be reachable anonymously.
router.get('/voices', authenticate, async (_req: Request, res: Response) => {
  const gemini = isGeminiTtsConfigured() ? geminiVoices() : [];
  if (!isTtsConfigured()) return gemini.length ? res.json({ data: gemini }) : res.status(501).json({ message: NOT_CONFIGURED });
  try {
    const azure = (await listVoices()).filter((v) => !/^ka(-|$)/i.test(v.locale));
    res.json({ data: [...gemini, ...azure] });
  } catch (err) {
    if (sendError(res, err)) return;
    throw err;
  }
});

const synthesizeSchema = z.object({
  text: z.string().min(1).max(MAX_TTS_TEXT_LENGTH),
  voiceShortName: z.string().min(1),
  voiceLocale: z.string().min(1),
  speed: z.number().min(0.5).max(2).optional().default(1),
});

// A real provider call per request: rate-limited per IP on top of the mandatory login, sized for iterative narration tweaking
// (re-generating after editing text/voice/speed) without leaving room for bulk quota-draining abuse.
const synthesizeRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: 'Too many narration requests. Please wait a few minutes before trying again.',
});

router.post('/synthesize', authenticate, requireDigitalToolAccess('media-studio', { meter: 1 }), synthesizeRateLimit, async (req: Request, res: Response) => {
  const parsed = synthesizeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.issues });
  const { text, voiceShortName, voiceLocale, speed } = parsed.data;
  const georgian = isGeorgian(voiceLocale, voiceShortName);
  if (georgian ? !isGeminiTtsConfigured() : !isTtsConfigured()) return res.status(501).json({ message: georgian ? GEMINI_ONLY_MESSAGE : NOT_CONFIGURED });
  if (georgian && text.length > MAX_GEORGIAN_STUDIO_TEXT) return res.status(400).json({ message: `Georgian narration is limited to ${MAX_GEORGIAN_STUDIO_TEXT} characters per request.` });

  try {
    let audio: Buffer;
    if (georgian) {
      // A stale client may still send an Azure ka-GE voice name: it gets the default Gemini voice, never Azure.
      const voice = voiceShortName.startsWith(GEMINI_VOICE_PREFIX) ? resolveNarrationVoice(voiceShortName.slice(GEMINI_VOICE_PREFIX.length)) : DEFAULT_NARRATION_VOICE;
      audio = await transcodeWav(await geminiSpeechWav({ text, voice, blockKey: 'media-studio' }), { to: 'mp3', tempo: speed });
    } else {
      audio = await synthesizeSpeech({ text, voiceShortName, voiceLocale, speed, narration: true });
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Disposition', 'attachment; filename="narration.mp3"');
    res.send(audio);
  } catch (err) {
    if (sendError(res, err)) return;
    throw err;
  }
});

const readAloudSchema = z.object({ text: z.string().trim().min(1).max(MAX_GEMINI_TTS_TEXT) });
// Signed-in users only, per user: every new text is a paid call that also uses the live avatar's daily model quota (security review
// 2026-12-19). Repeat listeners of one article are served from the audio cache without a model call.
const readAloudRateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: 'Too many read-aloud requests. Please wait a few minutes.', keyGenerator: (req) => (req as Request & { user?: { id: string } }).user?.id ?? req.ip ?? 'unknown' });
/** Uncached read-aloud calls per server day (READ_ALOUD_DAILY_CALLS): keeps most of the Tier 1 quota (100/day) for the live avatar. */
export const READ_ALOUD_DAILY_CALLS = Math.max(0, Number(process.env.READ_ALOUD_DAILY_CALLS ?? 40) || 0);
const readAloudBudget = { day: '', used: 0 };
const georgianShare = (text: string) => {
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length ? letters.filter((c) => /[\u10A0-\u10FF\u1C90-\u1CBF]/.test(c)).length / letters.length : 0;
};

router.post('/read-aloud', authenticate, readAloudRateLimit, async (req: Request, res: Response) => {
  const parsed = readAloudSchema.safeParse(req.body);
  if (!parsed.success || georgianShare(parsed.data.text) < 0.5) return res.status(400).json({ message: `Send a Georgian text of 1-${MAX_GEMINI_TTS_TEXT} characters.` });
  if (!isGeminiTtsConfigured()) return res.status(501).json({ message: GEMINI_ONLY_MESSAGE });
  try {
    const onCacheMiss = () => {
      const day = new Date().toISOString().slice(0, 10);
      if (readAloudBudget.day !== day) Object.assign(readAloudBudget, { day, used: 0 });
      if (readAloudBudget.used >= READ_ALOUD_DAILY_CALLS) throw new GeminiTtsError('Georgian read-aloud has reached today\'s limit. Please try again tomorrow.', 429);
      readAloudBudget.used += 1;
    };
    // The live (fast) model: a reader is waiting for the first piece to start playing. MP3 keeps the response small.
    const { wav } = await synthesizeGeminiSpeech({ text: parsed.data.text, voice: DEFAULT_NARRATION_VOICE, blockKey: 'read-aloud', language: 'ka', model: GEMINI_TTS_LIVE_MODEL, onCacheMiss });
    const mp3 = await transcodeWav(wav, { to: 'mp3' });
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(mp3);
  } catch (err) {
    if (sendError(res, err)) return;
    throw err;
  }
});

export default router;
