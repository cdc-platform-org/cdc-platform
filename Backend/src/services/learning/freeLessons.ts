/**
 * Freemium of ready-made AI courses - the first FREE_LESSONS_PER_COURSE lessons (by section order, then lesson order) of a PUBLISHED
 * AI_AGENT_COURSE (never an instructor-led LIVE_WORKSHOP) open for any signed-in learner without enrollment; every later lesson needs access (enrollment / pass / trial, see learningAccessService).
 * Exports: freeLessonCount, freeQuota, pickFree, freeLessonIds, withFreeLessons, redactLockedLesson.
 * The decision is made on the server: a locked lesson is sent WITHOUT its video, resources, assignment and notes, so nothing protected
 * reaches the browser. The AI features (teacher, mentor, voice practice) stay behind real access: they cost money per call.
 * A course with no more lessons than the free count keeps its LAST lesson locked (nothing to sell otherwise).
 * FREE_LESSONS_PER_COURSE (env, 0-5, default 2; 0 switches the freemium off) is the single lever.
 */
import { prisma } from '../../lib/prisma';

export function freeLessonCount(): number {
  const text = (process.env.FREE_LESSONS_PER_COURSE ?? '').trim();
  if (text === '') return 2;
  const raw = Number.parseInt(text, 10);
  if (!Number.isFinite(raw) || raw < 0) {
    // A typo must not silently leave the freemium on or off: say so, and fall back to the default.
    console.warn('[freeLessons] FREE_LESSONS_PER_COURSE must be a number 0-5; using 2');
    return 2;
  }
  return Math.min(raw, 5);
}

const isTriable = (course: { status: string; deliveryMode: string }) => course.status === 'PUBLISHED' && course.deliveryMode === 'AI_AGENT_COURSE';

/** How many lessons are free for this course: 0 unless it is a PUBLISHED ready-made AI course (drafts are never public). */
export async function freeQuota(courseId: string): Promise<number> {
  const count = freeLessonCount();
  if (count === 0) return 0;
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { status: true, deliveryMode: true } });
  return course && isTriable(course) ? count : 0;
}

/** The free lessons out of the lessons in course order: at most `count`, and never the last one. */
export function pickFree(orderedIds: string[], count: number): string[] {
  return orderedIds.slice(0, Math.max(0, Math.min(count, orderedIds.length - 1)));
}

// Course order: section order, lesson order, then id as a stable tiebreak.
const COURSE_ORDER = [{ section: { order: 'asc' as const } }, { section: { id: 'asc' as const } }, { order: 'asc' as const }, { id: 'asc' as const }];

/** Ids of the free lessons of a course, in course order. */
export async function freeLessonIds(courseId: string): Promise<string[]> {
  const count = await freeQuota(courseId);
  if (count === 0) return [];
  const lessons = await prisma.lesson.findMany({ where: { section: { courseId } }, orderBy: COURSE_ORDER, select: { id: true }, take: count + 1 });
  return pickFree(lessons.map((l) => l.id), count);
}

/**
 * Catalog rows plus `freeLessons`, the number behind the "try for free" button: the opening free lessons that have a video or notes.
 * Agent-built lessons can have neither (their content is the paid AI teacher), and the button must not lead to an empty page.
 */
export async function withFreeLessons<T extends { id: string; status: string; deliveryMode: string }>(courses: T[]): Promise<Array<T & { freeLessons: number }>> {
  const count = freeLessonCount();
  return Promise.all(courses.map(async (course) => {
    if (count === 0 || !isTriable(course)) return { ...course, freeLessons: 0 };
    const lessons = await prisma.lesson.findMany({ where: { section: { courseId: course.id } }, orderBy: COURSE_ORDER, select: { bunnyVideoId: true, conspectusKa: true, conspectusEn: true }, take: count + 1 });
    const free = lessons.slice(0, Math.max(0, Math.min(count, lessons.length - 1))); // as pickFree: never the last lesson
    const empty = free.findIndex((l) => !l.bunnyVideoId && !l.conspectusKa && !l.conspectusEn);
    return { ...course, freeLessons: empty === -1 ? free.length : empty };
  }));
}

/** The public shell of a locked lesson: title, length and the learner's own tick (not protected content). */
export function redactLockedLesson<T extends { id: string; title: string; titleEn?: string | null; durationSeconds: number | null; order: number; progress?: Array<{ completed: boolean }> }>(lesson: T) {
  return { id: lesson.id, title: lesson.title, titleEn: lesson.titleEn ?? null, durationSeconds: lesson.durationSeconds, order: lesson.order, locked: true as const, completed: lesson.progress?.[0]?.completed ?? false, resources: [] as string[], assignmentPrompt: null, conspectusStatus: null, conspectusKa: null, conspectusEn: null, conspectusRu: null, embedUrl: null, thumbnailUrl: null };
}
