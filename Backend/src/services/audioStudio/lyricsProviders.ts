/**
 * Speech-to-text with WORD TIMES for lyrics auto-sync: Azure OpenAI Whisper (verbose_json + word timestamps) or Azure AI Speech
 * fast transcription. Both are called over REST (no SDK), both return the same shape: the words as heard, each with its start and
 * end in seconds. The browser lines these up with the lyrics the user pasted (Frontend lyrics/align.ts), so mistakes of the
 * recogniser never replace the user's words. The audio is a 16 kHz mono WAV prepared by the browser and validated by the route.
 * Not here: credits, upload checks, which provider is configured (config.ts) or the HTTP route (routes/audioStudio.ts).
 */
import type { LyricsProviderId } from './config';

export interface TimedWordDto {
  text: string;
  start: number;
  end: number;
}

export interface Transcription {
  provider: LyricsProviderId;
  words: TimedWordDto[];
}

export class LyricsProviderError extends Error {
  constructor(readonly code: 'PROVIDER_FAILED' | 'NO_SPEECH', message: string) {
    super(message);
    this.name = 'LyricsProviderError';
  }
}

const REQUEST_TIMEOUT_MS = 180_000;
const MAX_WORDS = 6000;

type FetchLike = typeof fetch;

const env = (name: string) => (process.env[name] ?? '').trim();
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** `ka-GE` -> `ka`; anything that is not a plain language tag is dropped (the provider then detects the language). */
function languageOf(locale: string | null): string | null {
  const match = /^([a-z]{2,3})(?:-[A-Za-z0-9]{2,8})*$/u.exec(locale ?? '');
  return match ? match[1] : null;
}

/** Spreads the words of a phrase over its time span in proportion to their length (when the provider gave no word times). */
export function spreadPhrase(text: string, start: number, end: number): TimedWordDto[] {
  const words = text.split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [];
  const span = Math.max(end - start, 0.08 * words.length);
  const weights = words.map((w) => Math.max(1, w.length));
  const total = weights.reduce((sum, w) => sum + w, 0);
  let cursor = start;
  return words.map((word, i) => {
    const from = cursor;
    cursor += (span * weights[i]) / total;
    return { text: word, start: from, end: i === words.length - 1 ? start + span : cursor };
  });
}

/** Valid words only, at most MAX_WORDS, every time inside the recording (a provider's odd answer never reaches the browser). */
function clean(words: TimedWordDto[], maxSeconds: number): TimedWordDto[] {
  const inside = (value: number) => Math.min(maxSeconds, Math.max(0, value));
  return words
    .filter((w) => typeof w.text === 'string' && w.text.trim() && Number.isFinite(w.start) && Number.isFinite(w.end))
    .slice(0, MAX_WORDS)
    .map((w) => {
      const start = inside(w.start);
      return { text: w.text.trim(), start, end: Math.max(start, inside(w.end)) };
    });
}

async function post(url: string, init: RequestInit, fetchImpl: FetchLike): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new LyricsProviderError('PROVIDER_FAILED', 'The transcription service is not reachable.');
  }
  if (!res.ok) {
    // The body can echo parts of the request: log the status only.
    console.error(`[audio-studio] transcription provider answered ${res.status}`);
    throw new LyricsProviderError('PROVIDER_FAILED', 'The transcription service could not process this audio.');
  }
  try {
    const body: unknown = await res.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    throw new LyricsProviderError('PROVIDER_FAILED', 'The transcription service gave an unreadable answer.');
  }
}

function fromWhisper(body: Record<string, unknown>): TimedWordDto[] {
  const words = Array.isArray(body.words) ? (body.words as Array<Record<string, unknown>>) : [];
  const timed = words.flatMap((w) => {
    const start = num(w.start);
    const end = num(w.end);
    return typeof w.word === 'string' && start !== null && end !== null ? [{ text: w.word, start, end }] : [];
  });
  if (timed.length > 0) return timed;
  // An older API version answers with segments only: time the words inside each segment evenly.
  const segments = Array.isArray(body.segments) ? (body.segments as Array<Record<string, unknown>>) : [];
  return segments.flatMap((s) => {
    const start = num(s.start);
    const end = num(s.end);
    return typeof s.text === 'string' && start !== null && end !== null ? spreadPhrase(s.text, start, end) : [];
  });
}

async function whisper(wav: Buffer, locale: string | null, fetchImpl: FetchLike): Promise<TimedWordDto[]> {
  const endpoint = env('AZURE_OPENAI_ENDPOINT').replace(/\/+$/u, '');
  const deployment = encodeURIComponent(env('AUDIO_STUDIO_WHISPER_DEPLOYMENT'));
  const version = encodeURIComponent(env('AUDIO_STUDIO_WHISPER_API_VERSION') || '2024-06-01');
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'song.wav');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('temperature', '0');
  const language = languageOf(locale);
  if (language) form.append('language', language);
  const body = await post(`${endpoint}/openai/deployments/${deployment}/audio/transcriptions?api-version=${version}`, { method: 'POST', headers: { 'api-key': env('AZURE_OPENAI_API_KEY') }, body: form }, fetchImpl);
  return fromWhisper(body);
}

function fromSpeech(body: Record<string, unknown>): TimedWordDto[] {
  const phrases = Array.isArray(body.phrases) ? (body.phrases as Array<Record<string, unknown>>) : [];
  return phrases.flatMap((phrase) => {
    const offset = num(phrase.offsetMilliseconds) ?? 0;
    const duration = num(phrase.durationMilliseconds) ?? 0;
    const words = Array.isArray(phrase.words) ? (phrase.words as Array<Record<string, unknown>>) : [];
    const timed = words.flatMap((w) => {
      const from = num(w.offsetMilliseconds);
      const length = num(w.durationMilliseconds);
      return typeof w.text === 'string' && from !== null && length !== null ? [{ text: w.text, start: from / 1000, end: (from + length) / 1000 }] : [];
    });
    if (timed.length > 0) return timed;
    return typeof phrase.text === 'string' ? spreadPhrase(phrase.text, offset / 1000, (offset + duration) / 1000) : [];
  });
}

async function speech(wav: Buffer, locale: string | null, fetchImpl: FetchLike): Promise<TimedWordDto[]> {
  const region = encodeURIComponent(env('AZURE_SPEECH_REGION'));
  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'song.wav');
  // Without a locale the service picks one of its candidates itself; with one (ka-GE, en-US ...) it is used as given.
  const safeLocale = /^[a-z]{2,3}-[A-Za-z0-9]{2,8}$/u.test(locale ?? '') ? (locale as string) : null;
  form.append('definition', JSON.stringify(safeLocale ? { locales: [safeLocale] } : {}));
  const body = await post(`https://${region}.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2024-11-15`, { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': env('AZURE_SPEECH_KEY') }, body: form }, fetchImpl);
  return fromSpeech(body);
}

/**
 * Transcribes a 16 kHz mono WAV. `locale` is an optional BCP-47 tag from the user ("ka-GE"); `maxSeconds` is the recording's
 * length (word times past it are clamped to it).
 */
export async function transcribeWithWordTimes(provider: LyricsProviderId, wav: Buffer, locale: string | null, fetchImpl: FetchLike = fetch, maxSeconds = Number.POSITIVE_INFINITY): Promise<Transcription> {
  const words = clean(provider === 'whisper' ? await whisper(wav, locale, fetchImpl) : await speech(wav, locale, fetchImpl), maxSeconds);
  if (words.length === 0) throw new LyricsProviderError('NO_SPEECH', 'No singing or speech was recognised in this audio.');
  return { provider, words };
}
