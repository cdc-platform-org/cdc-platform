/**
 * Book Studio — cost estimates for model calls (plan §8.1, §9A.6). Used to reserve budget BEFORE a call and to show the cost to
 * the admin before they click. Exports: estimateTextCostUsd, actualTextCostUsd, TEXT_PRICE, maxOutputTokensForChapter.
 *
 * Prices are the platform's general chat deployment rates (USD per 1M tokens), overridable by env so a price change needs no
 * deploy. VERIFY against the Azure invoice after the first real book (plan §8.1: "est." until measured).
 * Georgian costs more tokens per character than English, so the same text length is estimated higher for KA.
 */
export const TEXT_PRICE = {
  inUsdPerM: Number(process.env.BOOK_STUDIO_TEXT_IN_USD_PER_M) || 2.5,
  outUsdPerM: Number(process.env.BOOK_STUDIO_TEXT_OUT_USD_PER_M) || 10,
};

const CHARS_PER_TOKEN = { EN: 4, KA: 1.8 } as const;
const OUTPUT_TOKENS_PER_WORD = { EN: 1.5, KA: 4 } as const;

export function actualTextCostUsd(promptTokens: number, completionTokens: number): number {
  return (promptTokens * TEXT_PRICE.inUsdPerM + completionTokens * TEXT_PRICE.outUsdPerM) / 1_000_000;
}

/** Worst-case estimate: the whole prompt plus the full output allowance (so the reserve never under-counts). */
export function estimateTextCostUsd(p: { promptChars: number; language: 'EN' | 'KA'; maxOutputTokens: number }): number {
  const promptTokens = Math.ceil(p.promptChars / CHARS_PER_TOKEN[p.language]);
  return Math.round(actualTextCostUsd(promptTokens, p.maxOutputTokens) * 10_000) / 10_000;
}

export function maxOutputTokensForChapter(language: 'EN' | 'KA', targetWords: number): number {
  return Math.min(16_000, Math.max(1500, Math.ceil(targetWords * OUTPUT_TOKENS_PER_WORD[language] * 1.3)));
}
