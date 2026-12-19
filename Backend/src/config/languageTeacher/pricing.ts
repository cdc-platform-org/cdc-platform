/**
 * Aia language teacher — provider unit prices in USD, the ONLY place cost
 * math reads them (services/liveAvatar/usageCost.ts). These are list prices
 * entered by hand: re-check them against the real Azure / Simli / Gemini
 * invoices before relying on the dollar figures for billing decisions. The
 * ledger is exactly as accurate as these numbers.
 *
 * Why "per million" fits micro-USD: $X per 1 000 000 units == X micro-USD per
 * unit, so the per-token / per-character math needs no division.
 */
export interface PricingUsd {
  llm: { promptPerMillionTokens: number; completionPerMillionTokens: number };
  speech: { ttsPerMillionChars: number; geminiTtsPerMillionChars: number; sttPerHour: number };
  simli: { perMinute: number };
}

export const PRICING_USD: PricingUsd = {
  // gpt-4o-mini / Gemini Flash class — the higher of the two, so the ledger over- rather than under-reports.
  llm: { promptPerMillionTokens: 0.15, completionPerMillionTokens: 0.6 },
  // Azure Speech: Neural TTS list price; real-time standard STT.
  // Gemini TTS (Georgian only, owner rule 2026-12-19) is billed per audio token: the Pro rate ($20 per 1M output tokens, 25 tokens a second)
  // at the measured ~795 Georgian characters a minute is ~$38 per 1M characters; 40 keeps the ledger on the high side, also for Flash-Lite.
  speech: { ttsPerMillionChars: 16, geminiTtsPerMillionChars: 40, sttPerHour: 1 },
  // Simli live avatar, pay-as-you-go minutes.
  simli: { perMinute: 0.05 },
};
