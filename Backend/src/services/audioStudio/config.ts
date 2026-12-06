/**
 * Settings of the Audio & Karaoke Studio's server side (AI stem separation worker, lyrics transcription), read from the
 * environment on every call so a changed App Service setting needs no code path to refresh. Everything here is OFF until
 * the owner sets the variables; the studio itself works without any of it (all audio work in the browser).
 * Variables: see Backend/.env.example ("Audio & Karaoke Studio"). Not here: calling the worker (stemsWorker.ts), the
 * providers (lyricsProviders.ts), prices (aiCredits/creditCosts.ts).
 */
const MB = 1024 * 1024;

function clean(value: string | undefined): string {
  return (value ?? '').trim();
}

/** A positive number from the environment, clamped to [min, max]; the fallback when unset or not a number. */
function numberFrom(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(clean(value));
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(max, Math.max(min, parsed)) : fallback;
}

export interface StemsWorkerConfig {
  /** Base URL of the GPU worker (no trailing slash). */
  url: string;
  /** Bearer key the worker expects. */
  key: string;
  /** HMAC secret of the job tokens handed to the browser. */
  secret: string;
}

/**
 * The stem worker, or null when it is not (fully) configured. The URL must be https (the song and the key travel
 * there), except a worker on this machine for development. The URL comes from the environment only, never from a request.
 */
export function stemsWorkerConfig(): StemsWorkerConfig | null {
  const url = clean(process.env.AUDIO_STEMS_WORKER_URL).replace(/\/+$/u, '');
  const key = clean(process.env.AUDIO_STEMS_WORKER_KEY);
  const secret = clean(process.env.AUDIO_STUDIO_JOB_SECRET);
  if (!url || !key || secret.length < 32) return null;
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/iu.test(url);
  if (!local && !/^https:\/\//iu.test(url)) return null;
  return { url, key, secret };
}

export interface AudioStudioLimits {
  /** Largest song file accepted for stem separation. */
  stemsUploadBytes: number;
  /** Longest song (minutes) the worker is asked to separate. Informational for the UI; the worker enforces it. */
  stemsMaxMinutes: number;
  /** Longest recording (minutes) sent to the transcription provider. */
  lyricsMaxMinutes: number;
  /**
   * How long a stem job token stays valid. The worker keeps a finished job for WORKER_TTL_SECONDS (45 minutes by default)
   * AFTER it finished, so the token always ends before the results do.
   */
  jobTtlMs: number;
}

export function audioStudioLimits(): AudioStudioLimits {
  return {
    stemsUploadBytes: numberFrom(process.env.AUDIO_STUDIO_MAX_UPLOAD_MB, 40, 1, 200) * MB,
    stemsMaxMinutes: numberFrom(process.env.AUDIO_STEMS_MAX_MINUTES, 8, 1, 30),
    lyricsMaxMinutes: numberFrom(process.env.AUDIO_STUDIO_LYRICS_MAX_MINUTES, 10, 1, 30),
    jobTtlMs: 40 * 60 * 1000,
  };
}

export type LyricsProviderId = 'whisper' | 'speech';

/**
 * Which service times the lyrics. AUDIO_STUDIO_LYRICS_PROVIDER = whisper | speech picks one explicitly (null if that one is
 * not configured); unset means the first configured of Azure OpenAI Whisper, then Azure AI Speech (fast transcription).
 */
export function lyricsProvider(): LyricsProviderId | null {
  const whisper = !!clean(process.env.AZURE_OPENAI_ENDPOINT) && !!clean(process.env.AZURE_OPENAI_API_KEY) && !!clean(process.env.AUDIO_STUDIO_WHISPER_DEPLOYMENT);
  const speech = !!clean(process.env.AZURE_SPEECH_KEY) && !!clean(process.env.AZURE_SPEECH_REGION);
  const wanted = clean(process.env.AUDIO_STUDIO_LYRICS_PROVIDER).toLowerCase();
  if (wanted === 'whisper') return whisper ? 'whisper' : null;
  if (wanted === 'speech') return speech ? 'speech' : null;
  if (whisper) return 'whisper';
  return speech ? 'speech' : null;
}
