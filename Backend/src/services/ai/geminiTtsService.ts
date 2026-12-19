/**
 * Gemini TTS (model: GEMINI_TTS_MODEL in geminiTtsVoices.ts) narration: one short caption in, a 24 kHz mono WAV out, in one of the allowlisted voices
 * (geminiTtsVoices.ts). The 2.5 models return raw 16-bit PCM, wrapped into a WAV here; the 3.x models return a WAV, kept as is. Every result is stored in the file storage
 * (Bunny, or the local /uploads fallback) under a name derived from voice + block + text, so the same text in the same block and voice
 * is generated once and then only downloaded. The key comes from utils/env (GEMINI_API_KEY) and is sent as a header, never in a URL
 * or a log line. The lesson renderer calls this through learning/lessonNarration.ts.
 */
import crypto from 'crypto';
import { BACKEND_URL, BUNNY_CDN_URL, GEMINI_API_KEY } from '../../utils/env';
import { isBunnyStorageConfigured } from '../integrations/bunnyStorage';
import { uploadImage } from '../integrations/imageStorage';
import { GEMINI_TTS_MODEL, GEMINI_TTS_MODELS, NARRATION_STYLE_VERSION, NarrationVoiceId, narrationStylePrompt, narrationVoiceSchema } from './geminiTtsVoices';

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
const ATTEMPTS = 3;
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
export function describeQuota(body: unknown): { daily: boolean; message: string } {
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
  return { daily, message };
}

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

/**
 * Up to ATTEMPTS tries of REQUEST_TIMEOUT_MS each. `deadlineAt` (epoch ms) is for callers that answer an HTTP request (Media Studio in
 * routes/tts.ts): three 90 s tries would outlast the client's and App Service's timeouts, so each try gets at most the time left and
 * none starts, and no pause is taken, when less than MIN_ATTEMPT_MS would remain. Without it (lesson renders) nothing changes.
 */
async function callGemini(text: string, voice: NarrationVoiceId, language: string, model: string, deadlineAt?: number): Promise<{ audio: Buffer; mimeType: string }> {
  let lastError = 'no time was left before the request deadline';
  let made = 0;
  const timeLeft = () => (deadlineAt === undefined ? Infinity : deadlineAt - Date.now());
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const timeoutMs = Math.min(REQUEST_TIMEOUT_MS, timeLeft());
    if (timeoutMs < MIN_ATTEMPT_MS) break;
    made = attempt;
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: narrationStylePrompt(language) + text }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const json = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[] };
        const inline = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
        if (inline?.data) return { audio: Buffer.from(inline.data, 'base64'), mimeType: inline.mimeType ?? '' };
        lastError = 'the model returned no audio';
      } else {
        lastError = `HTTP ${res.status}`;
        if (res.status === 429) {
          const quota = describeQuota(await res.json().catch(() => null));
          if (quota.daily) throw new GeminiTtsError(quota.message, 429);
          lastError = quota.message;
        }
        // A bad request or a bad key will not get better by trying again.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new GeminiTtsError(`Gemini TTS request failed (${lastError}).`, res.status === 401 || res.status === 403 ? 502 : 400);
      }
    } catch (err) {
      if (err instanceof GeminiTtsError) throw err;
      lastError = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timed out' : 'network error';
    }
    if (attempt < ATTEMPTS) {
      const pause = 1500 * attempt;
      if (timeLeft() - pause < MIN_ATTEMPT_MS) break;
      await sleep(pause);
    }
  }
  throw new GeminiTtsError(`Gemini TTS failed after ${made} attempt${made === 1 ? '' : 's'} (${lastError}).`, 503);
}

/**
 * WAV bytes for `text` spoken by `voice`; `blockKey` names the lesson block (slide) the text belongs to. `cached` says no model call was made.
 * `model` (default GEMINI_TTS_MODEL) must come from the allowlist in geminiTtsVoices.ts: it goes into the request URL.
 * `deadlineAt` (epoch ms) bounds the model call's retries for a caller that answers an HTTP request (see callGemini).
 */
export async function synthesizeGeminiSpeech(params: { text: string; voice: string; blockKey: string; language: string; model?: string; onCacheMiss?: () => void; deadlineAt?: number }): Promise<{ wav: Buffer; cached: boolean }> {
  if (!isGeminiTtsConfigured()) throw new GeminiTtsError('Gemini TTS is not configured (GEMINI_API_KEY is missing).', 501);
  const voice = narrationVoiceSchema.safeParse(params.voice);
  if (!voice.success) throw new GeminiTtsError('Unsupported narration voice.', 400);
  const text = params.text.replace(/\s+/g, ' ').trim();
  if (!text) throw new GeminiTtsError('There is no readable text to narrate.', 400);
  if (text.length > MAX_GEMINI_TTS_TEXT) throw new GeminiTtsError(`Text is too long for one narration line (max ${MAX_GEMINI_TTS_TEXT} characters).`, 400);

  const model = params.model ?? GEMINI_TTS_MODEL;
  if (!(GEMINI_TTS_MODELS as readonly string[]).includes(model)) throw new GeminiTtsError('Unsupported Gemini TTS model.', 400);
  const file = ttsCacheFile({ text, voice: voice.data, blockKey: params.blockKey, language: params.language, model });
  const hit = await readCache(file);
  if (hit) return { wav: hit, cached: true };

  // Runs before the paid call only: a caller's budget check throws here to refuse, while cached audio is still served.
  params.onCacheMiss?.();
  const answer = await callGemini(text, voice.data, params.language, model, params.deadlineAt);
  const wav = audioToWav(answer.audio, answer.mimeType);
  // A failed store only costs a regeneration next time; it must not fail the render.
  await uploadImage({ buffer: wav, mimetype: 'audio/wav', folderName: CACHE_FOLDER, filename: file }).catch((err) =>
    console.warn('[geminiTts] could not store the audio cache:', err instanceof Error ? err.message : 'upload failed'));
  return { wav, cached: false };
}
