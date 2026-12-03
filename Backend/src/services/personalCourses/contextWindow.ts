/**
 * Personal courses - the sliding window of the mentor chat (keeps the tokens of a long conversation bounded). Pure functions.
 * Exports: WINDOW_TURNS, COMPRESS_AT, MAX_PENDING_IN_CONTEXT, MAX_MESSAGES_PER_LESSON, splitWindow, windowForPrompt.
 *
 * A lesson's chat can grow without end, but only this goes to the model each turn:
 *   1. the running SUMMARY of the old turns (written by a cheap model call, see mentorService.compressIfNeeded);
 *   2. the "pending" turns - older than the window but not summarized yet - kept word for word, so nothing is lost
 *      while the summary is behind (at most MAX_PENDING_IN_CONTEXT of them);
 *   3. the last WINDOW_TURNS turns word for word.
 * When COMPRESS_AT pending turns pile up they are folded into the summary and drop out of the prompt.
 */
export const WINDOW_TURNS = 8;
export const COMPRESS_AT = 6;
export const MAX_PENDING_IN_CONTEXT = 12;
/** A lesson keeps at most this many chat lines (storage and abuse bound). */
export const MAX_MESSAGES_PER_LESSON = 200;

export interface Timed {
  createdAt: Date;
}

export function splitWindow<T extends Timed>(messages: readonly T[], summaryUpTo: Date | null): { recent: T[]; pending: T[]; shouldCompress: boolean } {
  const recent = messages.slice(-WINDOW_TURNS);
  const older = messages.slice(0, Math.max(0, messages.length - WINDOW_TURNS));
  const pending = summaryUpTo ? older.filter((m) => m.createdAt > summaryUpTo) : [...older];
  return { recent: [...recent], pending, shouldCompress: pending.length >= COMPRESS_AT };
}

/** The turns that go word for word into the prompt, oldest first. */
export function windowForPrompt<T extends Timed>(messages: readonly T[], summaryUpTo: Date | null): T[] {
  const { recent, pending } = splitWindow(messages, summaryUpTo);
  return [...pending.slice(-MAX_PENDING_IN_CONTEXT), ...recent];
}
