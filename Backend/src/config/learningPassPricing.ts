/**
 * Display prices of the learning passes (funnel: free trial -> 30-day pass; the 7-day pass is no longer shown, 2026-12-16).
 * Exports: LEARNING_PASS_PRICES_GEL.
 *
 * Whole lari, DISPLAY ONLY: this repo has no pass checkout yet, so nothing here charges anybody or grants access
 * (a LearningPass row is what grants it). services/personalCourses uses these numbers in the upgrade offers it
 * sends to the learner; change the price in this one place when the owner changes it.
 */
export const LEARNING_PASS_PRICES_GEL = {
  /** 30-day pass: several courses in parallel + the AI mentor + certification. */
  monthly30: 199,
} as const;
