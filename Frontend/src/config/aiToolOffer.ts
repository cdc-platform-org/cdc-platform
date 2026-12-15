// One frontend source of truth for the AI-tool trial length and the IMIAKO
// price shown in marketing copy (homepage, /tools, course catalog, store,
// IMIAKO paywall). Texts use these through i18n interpolation
// ({{days}}, {{price}}) instead of hard-coding numbers per language.
//
// These MIRROR the backend, which is what actually grants the trial and
// charges the price:
//   AI_TOOL_TRIAL_DAYS        <- Backend/src/config/aiToolTrials.ts
//   IMIAKO_PRICE_MINOR        <- Backend/src/config/aiToolSubscriptions.ts (AI_TOOL_MONTHLY_PRICE_MINOR)
//   IMIAKO_ACCESS_PERIOD_DAYS <- Backend englishTutorSubscriptionService.ts (TUTOR_SUBSCRIPTION_PERIOD_DAYS)
// Backend/src/config/__tests__/aiToolOfferSync.test.ts fails if they drift.

export const AI_TOOL_TRIAL_DAYS = 7;
export const IMIAKO_PRICE_MINOR = 2900;
export const IMIAKO_PRICE_GEL = IMIAKO_PRICE_MINOR / 100;
export const IMIAKO_ACCESS_PERIOD_DAYS = 30;

/** Interpolation values for i18n strings: t('imiakoPricing', IMIAKO_OFFER_VARS). */
export const IMIAKO_OFFER_VARS = { days: AI_TOOL_TRIAL_DAYS, price: IMIAKO_PRICE_GEL } as const;
