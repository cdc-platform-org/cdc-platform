/**
 * Express router mounted at `/api/tts` (see server.ts).
 * Endpoints:
 *   GET  /voices        Media Studio voice list: Azure voices for every language except Georgian, which offers the Gemini voices
 *   POST /synthesize    Media Studio narration (MP3). Georgian -> Gemini TTS, the rest -> Azure Speech
 *   POST /read-aloud    Georgian read-aloud for signed-in users (blog, forum, course tutor, SmartReader): Gemini TTS, MP3, cached, daily cap
 *                       (global, plus an optional per-user share: READ_ALOUD_USER_DAILY_CALLS)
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
import { GEMINI_PIECE_LIMIT, geminiSpeechWav, transcodeWav } from '../services/ai/geminiSpeech';
import { DEFAULT_NARRATION_VOICE, GEMINI_TTS_LIVE_MODEL, NARRATION_VOICE_IDS, resolveNarrationVoice } from '../services/ai/geminiTtsVoices';

const router = Router();

const GEMINI_ONLY_MESSAGE = 'Georgian speech uses Gemini TTS only, and it is not configured yet (GEMINI_API_KEY).';
const NOT_CONFIGURED = 'Text-to-speech is not configured yet (AZURE_SPEECH_KEY/AZURE_SPEECH_REGION).';
/**
 * Georgian Media Studio text: at most one Gemini piece, i.e. one Pro call per request. The old 3000 meant up to three Pro calls in a
 * row (Pro took 8-13 s per short line, each call may retry), which could outlast the client's 180 s and App Service's ~230 s request
 * limits. Frontend/pages/dashboard/tools/media-studio.tsx mirrors this number (MAX_TTS_CHARS_KA).
 */
export const MAX_GEORGIAN_STUDIO_TEXT = GEMINI_PIECE_LIMIT;
/** Time the Georgian Media Studio model call may take with its retries: under the client's 180 s, leaving room for the cache store and ffmpeg. */
export const GEORGIAN_STUDIO_GEMINI_MS = 150_000;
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
  const deadlineAt = Date.now() + GEORGIAN_STUDIO_GEMINI_MS;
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
      audio = await transcodeWav(await geminiSpeechWav({ text, voice, blockKey: 'media-studio', deadlineAt }), { to: 'mp3', tempo: speed });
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

/**
 * The day's budget of uncached read-aloud calls. It lives in this process's memory only: every App Service instance keeps its own
 * count and a restart starts again from 0, so with N instances the real ceiling is N x the limit (an exact cap would need a shared
 * counter in the DB or Redis). Only a Gemini call that returned audio counts: a timeout, 5xx or quota error must not use up the day.
 * Calls still running are held apart (inFlight), so parallel requests cannot all pass the check before any of them is counted.
 */
export function createDailyCallBudget(limit: number, today: () => string = () => new Date().toISOString().slice(0, 10)) {
  const state = { day: '', used: 0, inFlight: 0 };
  const rollOver = () => {
    const day = today();
    if (state.day !== day) Object.assign(state, { day, used: 0 });
  };
  return {
    /** Before a paid call: 429 once the day's finished plus running calls reach the limit, otherwise holds one slot. */
    reserve(): void {
      rollOver();
      if (state.used + state.inFlight >= limit) {
        // Slots held only by calls still running free up in a minute or two (or stay free if those calls fail): not "tomorrow".
        throw state.used >= limit
          ? new GeminiTtsError('Georgian read-aloud has reached today\'s limit. Please try again tomorrow.', 429)
          : new GeminiTtsError('Georgian read-aloud is busy right now. Please try again in a minute.', 429);
      }
      state.inFlight += 1;
    },
    /** After the call: frees the slot, and counts it against the day only when Gemini returned audio. */
    release(succeeded: boolean): void {
      state.inFlight = Math.max(0, state.inFlight - 1);
      if (!succeeded) return;
      rollOver();
      state.used += 1;
    },
    snapshot: () => ({ ...state }),
  };
}
const readAloudBudget = createDailyCallBudget(READ_ALOUD_DAILY_CALLS);

/**
 * One user's share of the day (READ_ALOUD_USER_DAILY_CALLS, default 0 = off): uncached calls one user may start per server day, so a
 * single account cannot use up the shared READ_ALOUD_DAILY_CALLS for every other reader. Bursts are already capped per user by
 * readAloudRateLimit above (30 requests in 10 minutes, cached ones included), so this only adds the daily share.
 * Off by default because it can refuse a legitimate heavy reader: 1500 characters are one call, so a cap of 20 (half the default
 * global 40) is about three long articles of audio nobody has listened to before. Set it once one account draining the day is seen.
 * Same limits as the global budget: per App Service instance, in memory, counted only when Gemini returned audio; and a second
 * account gets a second share (sign-up abuse is not stopped here).
 */
export const READ_ALOUD_USER_DAILY_CALLS = Math.max(0, Number(process.env.READ_ALOUD_USER_DAILY_CALLS ?? 0) || 0);

export function createPerUserDailyCap(limit: number, today: () => string = () => new Date().toISOString().slice(0, 10)) {
  let day = '';
  const users = new Map<string, { used: number; inFlight: number }>();
  const rollOver = () => {
    const current = today();
    if (day === current) return;
    day = current;
    // A new day starts at 0 for everyone; users with a call still running keep their entry so its release finds it.
    for (const [id, user] of users) {
      if (user.inFlight) user.used = 0;
      else users.delete(id);
    }
  };
  const entry = (userId: string) => {
    let user = users.get(userId);
    if (!user) users.set(userId, (user = { used: 0, inFlight: 0 }));
    return user;
  };
  return {
    /** Before a paid call: 429 once this user's finished plus running calls reach the limit, otherwise holds one slot. 0 = off. */
    reserve(userId: string): void {
      if (limit <= 0) return;
      rollOver();
      const user = entry(userId);
      if (user.used + user.inFlight >= limit) {
        throw user.used >= limit
          ? new GeminiTtsError('You have used today\'s Georgian read-aloud. Please try again tomorrow.', 429)
          : new GeminiTtsError('Your other Georgian read-aloud is still being prepared. Please try again in a minute.', 429);
      }
      user.inFlight += 1;
    },
    /** After the call: frees the slot, and counts it against this user's day only when Gemini returned audio. */
    release(userId: string, succeeded: boolean): void {
      if (limit <= 0) return;
      const user = users.get(userId);
      if (user) user.inFlight = Math.max(0, user.inFlight - 1);
      if (!succeeded) return;
      rollOver();
      entry(userId).used += 1;
    },
    snapshot: (userId: string) => ({ day, ...(users.get(userId) ?? { used: 0, inFlight: 0 }) }),
  };
}
const readAloudUserCap = createPerUserDailyCap(READ_ALOUD_USER_DAILY_CALLS);

/**
 * Share of Georgian letters among all letters. Narration chunks of lessons and tutor answers carry English terms and code, so a
 * Georgian chunk can be mostly Latin letters; 0.2 still refuses an English text with a Georgian word slipped in, which keeps this
 * endpoint from being free TTS for other languages (it is also behind login, a per-user rate limit and the daily budget).
 */
export const MIN_GEORGIAN_SHARE = 0.2;
export const georgianShare = (text: string): number => {
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length ? letters.filter((c) => /[\u10A0-\u10FF\u1C90-\u1CBF]/.test(c)).length / letters.length : 0;
};

router.post('/read-aloud', authenticate, readAloudRateLimit, async (req: Request, res: Response) => {
  const parsed = readAloudSchema.safeParse(req.body);
  if (!parsed.success || georgianShare(parsed.data.text) < MIN_GEORGIAN_SHARE) return res.status(400).json({ message: `Send a Georgian text of 1-${MAX_GEMINI_TTS_TEXT} characters.` });
  if (!isGeminiTtsConfigured()) return res.status(501).json({ message: GEMINI_ONLY_MESSAGE });
  const userId = req.user!.id;
  let reserved = false;
  let succeeded = false;
  try {
    // Called only on a cache miss, right before the paid call: cached audio is still served once the day's budget is used up.
    // The user's share is checked after the global slot is held, and a refusal there gives that slot back uncounted.
    const onCacheMiss = () => {
      readAloudBudget.reserve();
      try {
        readAloudUserCap.reserve(userId);
      } catch (err) {
        readAloudBudget.release(false);
        throw err;
      }
      reserved = true;
    };
    // The live (fast) model: a reader is waiting for the first piece to start playing. MP3 keeps the response small.
    const { wav } = await synthesizeGeminiSpeech({ text: parsed.data.text, voice: DEFAULT_NARRATION_VOICE, blockKey: 'read-aloud', language: 'ka', model: GEMINI_TTS_LIVE_MODEL, onCacheMiss });
    succeeded = true;
    const mp3 = await transcodeWav(wav, { to: 'mp3' });
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.send(mp3);
  } catch (err) {
    if (sendError(res, err)) return;
    throw err;
  } finally {
    // Gemini answered with audio = one call of the day, even if ffmpeg fails afterwards; a failed call frees its slot uncounted.
    if (reserved) {
      readAloudBudget.release(succeeded);
      readAloudUserCap.release(userId, succeeded);
    }
  }
});

export default router;
