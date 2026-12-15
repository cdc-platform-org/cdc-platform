/**
 * Link between personal-course lessons and the Code Studio (the web-programming twin of studio/DesignStudio/tour/designLesson.ts).
 *   - isCodeLesson(): is this lesson about web programming (HTML, CSS, JavaScript, front-end).
 *   - codeStudioHref(): /dashboard/tools/code-studio?mode=code&tour=1&lesson=<id>; the lesson id (a uuid) lets the studio keep a
 *     draft per lesson and hand the work in to that lesson.
 *   - rememberCodeTask() / readCodeTask(): the practice task travels in localStorage, not the URL (long or personal text never
 *     lands in links or server logs), and is read once.
 * Used by personalCourses/PracticeBlock.tsx, LessonView.tsx and pages/dashboard/tools/code-studio.tsx.
 */

// Web programming only: the studio runs HTML/CSS/JS, so a Python or SQL-theory lesson does not get it.
const WEB = /\bhtml5?\b|\bcss3?\b|javascript|\bjs\b|typescript|front-?end|web ?(develop|programm|design|page|site)|webentwickl|développement web|desarrollo web|programación web|web geliştir|veb proqram|ვებ.?(პროგრამ|გვერდ|საიტ|დეველოპ)|ფრონტ.?ენდ|веб.?(програм|розроб|разраб|сайт|сторін)|վեբ|\bdom\b|flexbox|\breact\b/i;

export function isCodeLesson(texts: Array<string | null | undefined>): boolean {
  return texts.some((t) => !!t && WEB.test(t));
}

export function codeStudioHref(lessonId: string): string {
  return `/dashboard/tools/code-studio?mode=code&tour=1&lesson=${encodeURIComponent(lessonId)}`;
}

const TASK_KEY = 'cdc.codeStudio.tourTask';
const TASK_MAX = 600;
const TASK_TTL_MS = 30 * 60 * 1000;

export function rememberCodeTask(text: string): void {
  try {
    localStorage.setItem(TASK_KEY, JSON.stringify({ text: text.slice(0, TASK_MAX), at: Date.now() }));
  } catch {
    /* storage blocked: the tour simply runs without the task card */
  }
}

/** The task handed over by a lesson in the last 30 minutes; removed once read. */
export function readCodeTask(): string | null {
  try {
    const raw = localStorage.getItem(TASK_KEY);
    if (!raw) return null;
    localStorage.removeItem(TASK_KEY);
    const parsed = JSON.parse(raw) as { text?: unknown; at?: unknown };
    if (typeof parsed.text !== 'string' || typeof parsed.at !== 'number') return null;
    if (Date.now() - parsed.at > TASK_TTL_MS) return null;
    return parsed.text.slice(0, TASK_MAX);
  } catch {
    return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The ?lesson= value when it is a well-formed id, else null (the studio then works without hand-in). */
export const lessonIdFromQuery = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v : null);
