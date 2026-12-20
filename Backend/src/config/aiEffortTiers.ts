/**
 * AI effort tiers for the Aia chat (auto / fast / deep): the rolling-window limit of the "deep" tier
 * and the thresholds of the deterministic "auto" router. The logic lives in
 * services/ai/aiQuotaService.ts; which Azure deployment each tier calls comes from the AI gateway's
 * main/mini tiers (services/aiGateway/config.ts), so no new deployment variable is introduced.
 *
 * Env (all optional, read once at start-up):
 *   AI_DEEP_LIMIT            deep requests per user inside one window (default 15; 0 = deep switched off,
 *                            every deep request is answered by the fast tier)
 *   AI_DEEP_WINDOW_HOURS     length of the rolling window in hours (default 5; fractions allowed)
 *   AI_AUTO_DEEP_MIN_CHARS   under "auto", a message at least this long goes to deep (default 280;
 *                            the Aia chat accepts at most 600 characters)
 */

export const EFFORT_TIERS = ['auto', 'fast', 'deep'] as const;
export type EffortTier = (typeof EFFORT_TIERS)[number];

export interface EffortConfig {
  /** Deep requests allowed per user in one rolling window. 0 = deep is off. */
  deepLimit: number;
  /** Rolling window length in milliseconds. */
  windowMs: number;
  /** "auto" sends a message of at least this many characters to deep. */
  autoDeepMinChars: number;
}

const HOUR_MS = 60 * 60 * 1000;

// A missing, empty or malformed value keeps the default; a negative one is treated as missing.
function numberEnv(key: string, fallback: number, { allowZero }: { allowZero: boolean }): number {
  const raw = process.env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n === 0)) return fallback;
  return n;
}

export const DEFAULT_EFFORT_CONFIG: EffortConfig = {
  deepLimit: 15,
  windowMs: 5 * HOUR_MS,
  autoDeepMinChars: 280,
};

export function loadEffortConfig(): EffortConfig {
  return {
    deepLimit: Math.floor(numberEnv('AI_DEEP_LIMIT', DEFAULT_EFFORT_CONFIG.deepLimit, { allowZero: true })),
    windowMs: Math.round(numberEnv('AI_DEEP_WINDOW_HOURS', DEFAULT_EFFORT_CONFIG.windowMs / HOUR_MS, { allowZero: false }) * HOUR_MS),
    autoDeepMinChars: Math.floor(numberEnv('AI_AUTO_DEEP_MIN_CHARS', DEFAULT_EFFORT_CONFIG.autoDeepMinChars, { allowZero: false })),
  };
}
