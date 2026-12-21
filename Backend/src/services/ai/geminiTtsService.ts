/**
 * Gemini TTS (model: GEMINI_TTS_MODEL in geminiTtsVoices.ts) narration: one short caption in, a 24 kHz mono WAV out, in one of the allowlisted voices
 * (geminiTtsVoices.ts). The 2.5 models return raw 16-bit PCM, wrapped into a WAV here; the 3.x models return a WAV, kept as is. Every result is stored in the file storage
 * (Bunny, or the local /uploads fallback) under a name derived from voice + block + text, so the same text in the same block and voice
 * is generated once and then only downloaded. The key comes from utils/env (GEMINI_API_KEY) and is sent as a header, never in a URL
 * or a log line. The lesson renderer calls this through learning/lessonNarration.ts, which splits long lines into short pieces first.
 * A line the main model cannot speak (500/503/429, no audio) goes to GEMINI_TTS_FALLBACK_MODELS in the same voice (see callGemini); a model
 * whose daily quota is used up is not asked again for a while (see quotaUsedUp).
 */
import crypto from 'crypto';
import { BACKEND_URL, BUNNY_CDN_URL, GEMINI_API_KEY } from '../../utils/env';
import { isBunnyStorageConfigured } from '../integrations/bunnyStorage';
import { uploadImage } from '../integrations/imageStorage';
import { GEMINI_TTS_FALLBACK_MODELS, GEMINI_TTS_MODEL, GEMINI_TTS_MODELS, NARRATION_STYLE_VERSION, NarrationVoiceId, narrationStylePrompt, narrationVoiceSchema } from './geminiTtsVoices';

export class GeminiTtsError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'GeminiTtsError';
    this.status = status;
  }
}

export const isGeminiTtsConfigured = (): boolean => !!GEMINI_API_KEY;

/** One caption is a sentence or two; this only stops a runaway script from becoming one huge paid request. */
export const MAX_GEMINI_TTS_TEXT = 1500;
const REQUEST_TIMEOUT_MS = 90_000;
/** Tries of the main model while another model can still take the line; every other model gets ATTEMPTS, and so does a main model on its own. */
const PRIMARY_ATTEMPTS = 2;
const ATTEMPTS = 3;
/** Pause after the 1st, 2nd and later failed try: 2 s, 5 s, 10 s. */
export const RETRY_WAITS_MS = [2000, 5000, 10_000];
/**
 * Background narration (lesson and tutorial renders: calls without a deadline) makes at most this many Gemini calls at once on this
 * instance, so the render queues together stay under the per-minute quota. Calls that answer a listener (deadline set) never wait here.
 */
export const MAX_BACKGROUND_CALLS = 2;
/** Under a caller's deadline no attempt starts with less time than this: a narration line cannot come back sooner anyway. */
const MIN_ATTEMPT_MS = 10_000;
const CACHE_FOLDER = 'tts-cache';
const PCM_RATE = 24_000;

export function pcmToWav(pcm: Buffer, sampleRate = PCM_RATE, channels = 1, bitDepth = 16): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE((sampleRate * channels * bitDepth) / 8, 28);
  header.writeUInt16LE((channels * bitDepth) / 8, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/**
 * Gemini answers raw 16-bit PCM ("audio/L16;codec=pcm;rate=24000") on the 2.5 models and a whole WAV file ("audio/wav")
 * on the 3.x ones: a WAV is kept as it is, PCM gets a header with the rate the answer names.
 */
export function audioToWav(audio: Buffer, mimeType = ''): Buffer {
  if (audio.length > 44 && audio.toString('ascii', 0, 4) === 'RIFF') return audio;
  const rate = Number(/rate=(\d+)/i.exec(mimeType)?.[1]);
  return pcmToWav(audio, Number.isInteger(rate) && rate >= 8000 && rate <= 96000 ? rate : PCM_RATE);
}

/**
 * The reason behind a 429, from Google's error body: a per-day quota will not clear by retrying a second later, so it is
 * reported at once with the time to wait; a per-minute limit is worth the short retries.
 */
export function describeQuota(body: unknown): { daily: boolean; message: string; retrySeconds: number | null } {
  const error = (body as { error?: { details?: { '@type'?: string; violations?: { quotaId?: string; quotaValue?: string; quotaDimensions?: { model?: string } }[]; retryDelay?: string }[] } })?.error;
  const details = Array.isArray(error?.details) ? error.details : [];
  const violation = details.flatMap((d) => (Array.isArray(d?.violations) ? d.violations : []))[0];
  const retry = details.find((d) => typeof d?.retryDelay === 'string')?.retryDelay;
  const daily = /PerDay/i.test(violation?.quotaId ?? '');
  // Google may send a short retryDelay even for a daily quota: under half an hour the wait is given in minutes, never "0 h".
  const seconds = retry ? Number.parseFloat(retry) : NaN;
  const wait = !Number.isFinite(seconds) || seconds <= 0 ? '' : seconds >= 1800 ? `about ${Math.round(seconds / 360) / 10} h` : `about ${Math.max(1, Math.ceil(seconds / 60))} min`;
  const limit = violation?.quotaValue && /^\d{1,9}$/.test(violation.quotaValue) ? violation.quotaValue : '?';
  const model = violation?.quotaDimensions?.model && /^[\w.-]{1,60}$/.test(violation.quotaDimensions.model) ? violation.quotaDimensions.model : GEMINI_TTS_MODEL;
  const message = daily
    ? `Gemini TTS daily quota is used up (${limit} requests a day for ${model}; one request = one narration line).${wait ? ` It resets in ${wait}.` : ''} Wait, raise the tier in Google AI Studio, or switch the GEMINI_TTS_MODEL app setting.`
    : 'Gemini TTS rate limit reached (HTTP 429).';
  return { daily, message, retrySeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null };
}

/**
 * Models whose daily quota Google reported as used up. Until `until` they are skipped without a request, so the other lines of a lesson
 * go straight to a model that can speak. In memory, per instance: at worst another instance finds out with one refused request. At most
 * QUOTA_RECHECK_MS, although the quota resets once a day: a raised tier or a new key is then noticed within the hour.
 */
const quotaUsedUp = new Map<string, { until: number; message: string }>();
const QUOTA_RECHECK_MS = 60 * 60_000;
const MIN_QUOTA_PAUSE_MS = 60_000;
function rememberQuota(model: string, quota: { message: string; retrySeconds: number | null }): void {
  const wait = quota.retrySeconds === null ? QUOTA_RECHECK_MS : quota.retrySeconds * 1000;
  quotaUsedUp.set(model, { until: Date.now() + Math.min(QUOTA_RECHECK_MS, Math.max(MIN_QUOTA_PAUSE_MS, wait)), message: quota.message });
}
/** The quota message while `model` is out for the day, otherwise null. */
function quotaMessageOf(model: string): string | null {
  const entry = quotaUsedUp.get(model);
  if (!entry) return null;
  if (entry.until > Date.now()) return entry.message;
  quotaUsedUp.delete(model);
  return null;
}
/** For tests: the memory outlives a single call. */
export const forgetUsedUpQuotas = (): void => quotaUsedUp.clear();

/** Storage file name for one caption: the hash covers everything that changes the sound (model, style, voice, block, text). */
export function ttsCacheFile(params: { text: string; voice: NarrationVoiceId; blockKey: string; language: string; model?: string }): string {
  const hash = crypto
    .createHash('sha256')
    .update([params.model ?? GEMINI_TTS_MODEL, NARRATION_STYLE_VERSION, params.language === 'ka' ? 'ka' : 'x', params.voice, params.blockKey, params.text].join('\u0000'))
    .digest('hex')
    .slice(0, 40);
  return `${params.voice}-${hash}.wav`;
}

const cacheUrl = (file: string): string =>
  isBunnyStorageConfigured() ? `${BUNNY_CDN_URL.replace(/\/$/, '')}/${CACHE_FOLDER}/${file}` : `${BACKEND_URL}/uploads/${CACHE_FOLDER}/${file}`;

async function readCache(file: string): Promise<Buffer | null> {
  try {
    const res = await fetch(cacheUrl(file), { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 44 && buf.toString('ascii', 0, 4) === 'RIFF' ? buf : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let backgroundCalls = 0;
const backgroundQueue: (() => void)[] = [];
/** Runs `fn` once fewer than MAX_BACKGROUND_CALLS background calls are running (first come, first served). */
async function inBackgroundSlot<T>(fn: () => Promise<T>): Promise<T> {
  while (backgroundCalls >= MAX_BACKGROUND_CALLS) await new Promise<void>((resolve) => backgroundQueue.push(resolve));
  backgroundCalls++;
  try {
    return await fn();
  } finally {
    backgroundCalls--;
    backgroundQueue.shift()?.();
  }
}

/** Google's one-line reason from an error body ({ error: { message } }), cut short; never a header or the key. */
export function googleReason(body: unknown): string {
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === 'string' ? message.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
}

type GeminiAnswer = { candidates?: { finishReason?: string; content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[] };

/**
 * The model call with retries. The main `model` gets PRIMARY_ATTEMPTS tries, then each of GEMINI_TTS_FALLBACK_MODELS (same voice) gets
 * ATTEMPTS. A 200 without `inlineData.data` is a failure like a 500 (Pro answers both on some long lines). A used-up daily quota or a 404
 * (model gone) moves to the next model at once. The call ends with the quota message (429) only when quotas are all that stopped it: a model
 * that has quota but failed on this text makes it a 503, since shorter text may still work (videoTutorials/captionSpeech.ts tries that).
 * Any other 4xx (bad request, bad key) ends it at once. Pauses: RETRY_WAITS_MS. `readStored` returns the audio a fallback model already
 * made for this line: it is served before that model is asked again, so rendering a lesson again does not pay for its lines twice.
 * `deadlineAt` (epoch ms) is for callers that answer an HTTP request (Media Studio in routes/tts.ts): each try gets at most the time left,
 * and none starts, and no pause is taken, when less than MIN_ATTEMPT_MS would remain. Errors name the model(s) and Google's short reason.
 * Returns the model that spoke.
 */
async function callGemini(text: string, voice: NarrationVoiceId, language: string, model: string, readStored: (model: string) => Promise<Buffer | null>, deadlineAt?: number): Promise<{ wav: Buffer; model: string; cached: boolean }> {
  const chain = [model, ...GEMINI_TTS_FALLBACK_MODELS.filter((m) => m !== model)];
  const tried: string[] = [];
  let lastError = 'no time was left before the request deadline';
  let made = 0;
  let pause = 0;
  /** Set while the latest model in the chain is out of its daily quota. */
  let quotaMessage: string | null = null;
  /** The last error of a model that still had quota. */
  let failure: string | null = null;
  const timeLeft = () => (deadlineAt === undefined ? Infinity : deadlineAt - Date.now());

  models: for (const [index, current] of chain.entries()) {
    if (current !== model) {
      const stored = await readStored(current);
      if (stored) return { wav: stored, model: current, cached: true };
    }
    quotaMessage = quotaMessageOf(current);
    if (quotaMessage) {
      lastError = quotaMessage;
      continue;
    }
    const later = chain.slice(index + 1);
    const attempts = current === model && later.some((m) => !quotaMessageOf(m)) ? PRIMARY_ATTEMPTS : ATTEMPTS;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (timeLeft() - pause < MIN_ATTEMPT_MS) break models;
      if (pause) await sleep(pause);
      made++;
      if (!tried.includes(current)) tried.push(current);
      pause = RETRY_WAITS_MS[Math.min(made, RETRY_WAITS_MS.length) - 1];
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${current}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
          body: JSON.stringify({
            contents: [{ parts: [{ text: narrationStylePrompt(language) + text }] }],
            generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
          }),
          signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, timeLeft())),
        });
        if (res.ok) {
          const candidate = ((await res.json()) as GeminiAnswer).candidates?.[0];
          const inline = candidate?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
          if (inline?.data) {
            if (current !== model) console.warn(`[geminiTts] ${model} failed (${lastError}); the line was spoken by ${current}.`);
            return { wav: audioToWav(Buffer.from(inline.data, 'base64'), inline.mimeType ?? ''), model: current, cached: false };
          }
          const reason = typeof candidate?.finishReason === 'string' && /^[A-Z_]{1,40}$/.test(candidate.finishReason) ? ` (finishReason ${candidate.finishReason})` : '';
          lastError = `the model returned no audio${reason}`;
        } else {
          const body = await res.json().catch(() => null);
          const reason = googleReason(body);
          lastError = `HTTP ${res.status}${reason ? `: ${reason}` : ''}`;
          if (res.status === 429) {
            const quota = describeQuota(body);
            lastError = quota.message;
            if (quota.daily) {
              rememberQuota(current, quota);
              quotaMessage = quota.message;
              pause = 0; // the next model has its own limits
              continue models;
            }
          } else if (res.status === 404 && later.length) {
            pause = 0;
            continue models; // this model is gone or renamed: no point in a second try
          } else if (res.status >= 400 && res.status < 500) {
            // A bad request or a bad key will not get better by trying again.
            throw new GeminiTtsError(`Gemini TTS request failed (${current}, ${lastError}).`, res.status === 401 || res.status === 403 ? 502 : 400);
          }
        }
      } catch (err) {
        if (err instanceof GeminiTtsError) throw err;
        lastError = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timed out' : 'network error';
      }
      failure = lastError;
    }
  }
  if (quotaMessage && !failure) throw new GeminiTtsError(quotaMessage, 429);
  if (quotaMessage) lastError = `${failure}; ${quotaMessage}`;
  throw new GeminiTtsError(`Gemini TTS failed after ${made} attempt${made === 1 ? '' : 's'} (${lastError})${tried.length ? ` — models tried: ${tried.join(' → ')}` : ''}.`, 503);
}

/**
 * WAV bytes for `text` spoken by `voice`; `blockKey` names the lesson block (slide) the text belongs to. `cached` says no model call was made.
 * `model` (default GEMINI_TTS_MODEL) must come from the allowlist in geminiTtsVoices.ts: it goes into the request URL.
 * `deadlineAt` (epoch ms) bounds the model call's retries for a caller that answers an HTTP request (see callGemini).
 */
export async function synthesizeGeminiSpeech(params: { text: string; voice: string; blockKey: string; language: string; model?: string; onCacheMiss?: () => void; deadlineAt?: number }): Promise<{ wav: Buffer; cached: boolean; model: string }> {
  if (!isGeminiTtsConfigured()) throw new GeminiTtsError('Gemini TTS is not configured (GEMINI_API_KEY is missing).', 501);
  const voice = narrationVoiceSchema.safeParse(params.voice);
  if (!voice.success) throw new GeminiTtsError('Unsupported narration voice.', 400);
  const text = params.text.replace(/\s+/g, ' ').trim();
  if (!text) throw new GeminiTtsError('There is no readable text to narrate.', 400);
  if (text.length > MAX_GEMINI_TTS_TEXT) throw new GeminiTtsError(`Text is too long for one narration line (max ${MAX_GEMINI_TTS_TEXT} characters).`, 400);

  const model = params.model ?? GEMINI_TTS_MODEL;
  if (!(GEMINI_TTS_MODELS as readonly string[]).includes(model)) throw new GeminiTtsError('Unsupported Gemini TTS model.', 400);
  const fileOf = (speaker: string) => ttsCacheFile({ text, voice: voice.data, blockKey: params.blockKey, language: params.language, model: speaker });
  const hit = await readCache(fileOf(model));
  if (hit) return { wav: hit, cached: true, model };

  // Runs before the paid call only: a caller's budget check throws here to refuse, while cached audio is still served.
  params.onCacheMiss?.();
  const call = () => callGemini(text, voice.data, params.language, model, (speaker) => readCache(fileOf(speaker)), params.deadlineAt);
  const answer = params.deadlineAt === undefined ? await inBackgroundSlot(call) : await call();
  if (answer.cached) return answer;
  // Stored under the model that really spoke: a fallback line is not served as the main model's audio, and the next render tries
  // the main model again (and takes this file, without a new request, if the main model still cannot speak).
  // A failed store only costs a regeneration next time; it must not fail the render.
  await uploadImage({ buffer: answer.wav, mimetype: 'audio/wav', folderName: CACHE_FOLDER, filename: fileOf(answer.model) }).catch((err) =>
    console.warn('[geminiTts] could not store the audio cache:', err instanceof Error ? err.message : 'upload failed'));
  return answer;
}
