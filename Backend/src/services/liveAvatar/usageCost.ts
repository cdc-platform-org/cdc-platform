/**
 * Pure cost math for the avatar / language-teacher usage ledger: usage deltas
 * -> micro-USD per component, and the "usage day" key. No Prisma here so it can
 * be unit-tested alone; persistence lives in usageLedger.ts, unit prices in
 * config/languageTeacher/pricing.ts.
 */
import { PRICING_USD } from '../../config/languageTeacher';

export const MICRO_PER_USD = 1_000_000;

/** What one action consumed. Every field is optional (0 when absent). */
export interface UsageDelta {
  llmPromptTokens?: number;
  llmCompletionTokens?: number;
  ttsChars?: number;
  sttSeconds?: number;
  videoSeconds?: number;
  practiceRounds?: number;
}

export interface CostBreakdownMicro {
  llm: number;
  speech: number;
  video: number;
  total: number;
}

// Round UP so the ledger never under-reports, but ignore float dust: 1000 *
// 0.15 is 150.00000000000003 in IEEE-754 and must not become 151.
const ceilMicro = (x: number): number => Math.max(0, Math.ceil(x - 1e-6));

export const usdToMicro = (usd: number): number => Math.round(usd * MICRO_PER_USD);
export const microToUsd = (micro: number): number => micro / MICRO_PER_USD;

export function llmCostMicro(promptTokens: number, completionTokens: number): number {
  const { promptPerMillionTokens, completionPerMillionTokens } = PRICING_USD.llm;
  return ceilMicro(promptTokens * promptPerMillionTokens + completionTokens * completionPerMillionTokens);
}

// Azure bills a CJK character (Han, kana, Hangul) as TWO characters — counting
// them as one would under-report every Chinese lesson by half.
// Code-point ranges (hex numbers, not a regex literal, so the source stays plain
// ASCII): Hangul Jamo, Hiragana/Katakana, Hangul compat., CJK ext. A, CJK
// unified, Hangul syllables, CJK compatibility ideographs.
const CJK_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x11ff],
  [0x3040, 0x30ff],
  [0x3130, 0x318f],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
];

/** Characters Azure Speech will bill for this text. */
export function ttsBillableChars(text: string): number {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    n += CJK_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi) ? 2 : 1;
  }
  return n;
}

/**
 * Ledger characters for a Gemini TTS line: the ledger prices every TTS character at the Azure rate, so Gemini characters are scaled up to
 * cost the same money (and to use up the daily character budget at the same speed as the cost).
 */
export function geminiTtsLedgerChars(text: string): number {
  return Math.ceil((ttsBillableChars(text) * PRICING_USD.speech.geminiTtsPerMillionChars) / PRICING_USD.speech.ttsPerMillionChars);
}

export const ttsCostMicro = (chars: number): number => ceilMicro(chars * PRICING_USD.speech.ttsPerMillionChars);
export const sttCostMicro = (seconds: number): number => ceilMicro((seconds * PRICING_USD.speech.sttPerHour * MICRO_PER_USD) / 3600);
export const videoCostMicro = (seconds: number): number => ceilMicro((seconds * PRICING_USD.simli.perMinute * MICRO_PER_USD) / 60);

/** Micro-USD one second of Simli video costs (used to turn a money budget into video seconds). */
export const videoMicroPerSecond = (): number => (PRICING_USD.simli.perMinute * MICRO_PER_USD) / 60;

export function costOfDelta(delta: UsageDelta): CostBreakdownMicro {
  const llm = llmCostMicro(delta.llmPromptTokens ?? 0, delta.llmCompletionTokens ?? 0);
  const speech = ttsCostMicro(delta.ttsChars ?? 0) + sttCostMicro(delta.sttSeconds ?? 0);
  const video = videoCostMicro(delta.videoSeconds ?? 0);
  return { llm, speech, video, total: llm + speech + video };
}

// Georgia has no DST (fixed UTC+4), so "today" for a learner is a plain offset.
const TBILISI_OFFSET_MS = 4 * 60 * 60 * 1000;

/** The usage day (Asia/Tbilisi calendar date) as a UTC-midnight Date, ready for a Postgres DATE column. */
export function usageDayKey(now: Date = new Date()): Date {
  const shifted = new Date(now.getTime() + TBILISI_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}
