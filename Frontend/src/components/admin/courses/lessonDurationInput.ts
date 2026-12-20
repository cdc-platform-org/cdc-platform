// Lesson length as the admin types it (minutes) and as it is stored (Lesson.durationSeconds): the "Duration" field of the course
// editor (LessonDetailsPanel.tsx) and the "recompute 35:00" preview of the course agent (readyCourses/DurationRecomputePanel.tsx).
// Pure (no imports) so it runs under `node --test`. The Backend caps a hand-set length at MAX_LESSON_MINUTES
// (services/learning/lessonDuration.ts) - keep the two equal.
export const MAX_LESSON_MINUTES = 300;

/** Whole minutes for the input box: '' for an unset (0) length, otherwise the stored seconds rounded to a minute (at least 1). */
export function minutesOf(durationSeconds: number | null | undefined): string {
  if (!durationSeconds || durationSeconds <= 0) return '';
  return String(Math.max(1, Math.round(durationSeconds / 60)));
}

/** The seconds to store for what the admin typed, or null when it is not a whole number of minutes from 1 to MAX_LESSON_MINUTES. */
export function secondsFromMinutes(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d{1,3}$/.test(text)) return null;
  const minutes = Number(text);
  return minutes >= 1 && minutes <= MAX_LESSON_MINUTES ? minutes * 60 : null;
}

/** "m:ss" exactly as the course player shows it (formatDuration in Frontend/pages/courses/[id]/learn.tsx). */
export function clockOf(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
