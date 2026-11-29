/**
 * AI-tool credits: the credit day is a calendar day in Georgia (Asia/Tbilisi, UTC+4, no daylight saving).
 * Exports: CREDIT_TIME_ZONE, creditDayKey, secondsUntilCreditReset, creditResetAt.
 */
export const CREDIT_TIME_ZONE = 'Asia/Tbilisi';

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: CREDIT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const clockFormat = new Intl.DateTimeFormat('en-GB', { timeZone: CREDIT_TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** "2026-11-30": the Tbilisi calendar date of this instant. */
export function creditDayKey(now = new Date()): string {
  return dayFormat.format(now);
}

/** Whole seconds from `now` to the next 00:00 in Tbilisi (1..86400). */
export function secondsUntilCreditReset(now = new Date()): number {
  const [h, m, s] = clockFormat.format(now).split(':').map(Number);
  const sinceMidnight = h * 3600 + m * 60 + s;
  return 86_400 - sinceMidnight;
}

/** The instant the daily allowance renews. */
export function creditResetAt(now = new Date()): Date {
  return new Date(now.getTime() + secondsUntilCreditReset(now) * 1000 - now.getMilliseconds());
}
