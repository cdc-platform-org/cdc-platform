/**
 * Hybrid storage of the Code Studio, the browser half: every change is kept in this device's localStorage (no request to
 * the server at all), one draft per lesson (or one "free" draft outside lessons). The server half is the explicit
 * "submit the assignment" (services/personalCourseService.submitLessonCode -> Backend services/personalCourses/codeSubmission.ts).
 * Storage can be blocked or full: then the studio still works, the draft is simply not kept.
 */

export interface CodeDraft { html: string; css: string; js: string; savedAt: number }

/** The server's limit (Backend schemas/personalCourseSchemas.ts CODE_SUBMISSION_MAX_BYTES), checked before sending. */
export const CODE_MAX_BYTES = 150 * 1024;

const PREFIX = 'cdc.codeStudio.draft.';
const keyOf = (lessonId: string | null | undefined) => PREFIX + (lessonId || 'free');

export function codeBytes(c: { html: string; css: string; js: string }): number {
  const enc = new TextEncoder();
  return enc.encode(c.html).length + enc.encode(c.css).length + enc.encode(c.js).length;
}

export function loadDraft(lessonId: string | null | undefined): CodeDraft | null {
  try {
    const raw = localStorage.getItem(keyOf(lessonId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<CodeDraft>;
    if (typeof d.html !== 'string' || typeof d.css !== 'string' || typeof d.js !== 'string') return null;
    return { html: d.html, css: d.css, js: d.js, savedAt: typeof d.savedAt === 'number' ? d.savedAt : 0 };
  } catch {
    return null;
  }
}

/** Returns the save time, or null when the browser refused (storage blocked or full). */
export function saveDraft(lessonId: string | null | undefined, code: { html: string; css: string; js: string }): number | null {
  try {
    const savedAt = Date.now();
    localStorage.setItem(keyOf(lessonId), JSON.stringify({ ...code, savedAt }));
    return savedAt;
  } catch {
    return null;
  }
}

export function clearDraft(lessonId: string | null | undefined): void {
  try {
    localStorage.removeItem(keyOf(lessonId));
  } catch {
    /* nothing to clear */
  }
}
