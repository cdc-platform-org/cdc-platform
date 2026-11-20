/**
 * Shared Gemini model order for generation and diagnostics. These versioned
 * Flash models were listed by this account's models API on 2026-11-20.
 * Retired 2.0/1.5 models returned 404 and broke file/audio-only requests,
 * which cannot use the Azure text fallback. Keep model upgrades explicit.
 */
export const GEMINI_MODEL_FALLBACK_SEQUENCE = ['gemini-3.5-flash', 'gemini-3.5-flash-lite'] as const;

export function isGeminiCapacityError(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  if (status === 429 || status === 503) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /\b(429|503)\b|overloaded|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand/i.test(message);
}
