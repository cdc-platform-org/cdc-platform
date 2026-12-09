/**
 * Freemium of catalog courses - the first FREE_LESSONS_PER_COURSE lessons (by section order, then lesson order) of a PUBLISHED course
 * open for any signed-in learner without enrollment; every later lesson needs access (enrollment / pass / trial, see learningAccessService).
 * Exports: freeLessonCount, freeQuota, pickFree, freeLessonIds, redactLockedLesson.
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

/** How many lessons are free for this course: 0 unless the course is PUBLISHED (drafts are never public). */
export async function freeQuota(courseId: string): Promise<number> {
  const count = freeLessonCount();
  if (count === 0) return 0;
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { status: true } });
  return course?.status === 'PUBLISHED' ? count : 0;
}

/** The free lessons out of the lessons in course order: at most `count`, and never the last one. */
export function pickFree(orderedIds: string[], count: number): string[] {
  return orderedIds.slice(0, Math.max(0, Math.min(count, orderedIds.length - 1)));
}

/** Ids of the free lessons of a course, in course order (section order, lesson order, then id as a stable tiebreak). */
export async function freeLessonIds(courseId: string): Promise<string[]> {
  const count = await freeQuota(courseId);
  if (count === 0) return [];
  const lessons = await prisma.lesson.findMany({
    where: { section: { courseId } },
    orderBy: [{ section: { order: 'asc' } }, { section: { id: 'asc' } }, { order: 'asc' }, { id: 'asc' }],
    select: { id: true },
    take: count + 1,
  });
  return pickFree(lessons.map((l) => l.id), count);
}

/** The public shell of a locked lesson: title, length and the learner's own tick (not protected content). */
export function redactLockedLesson<T extends { id: string; title: string; durationSeconds: number | null; order: number; progress?: Array<{ completed: boolean }> }>(lesson: T) {
  return { id: lesson.id, title: lesson.title, durationSeconds: lesson.durationSeconds, order: lesson.order, locked: true as const, completed: lesson.progress?.[0]?.completed ?? false, resources: [] as string[], assignmentPrompt: null, conspectusStatus: null, conspectusKa: null, conspectusEn: null, conspectusRu: null, embedUrl: null, thumbnailUrl: null };
}
