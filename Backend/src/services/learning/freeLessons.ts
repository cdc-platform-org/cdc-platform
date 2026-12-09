/**
 * Freemium of catalog courses - the first FREE_LESSONS_PER_COURSE lessons (by section order, then lesson order) of a PUBLISHED course
 * open for any signed-in learner without enrollment; every later lesson needs access (enrollment / pass / trial, see learningAccessService).
 * Exports: freeLessonCount, freeLessonIds, isFreeLesson, redactLockedLesson.
 * The decision is made on the server: a locked lesson is sent WITHOUT its video, resources, assignment and notes, so nothing protected
 * reaches the browser. The AI features (teacher, mentor, voice practice) stay behind real access: they cost money per call.
 * A course with no more lessons than the free count keeps its last lesson locked (nothing to sell otherwise).
 * FREE_LESSONS_PER_COURSE (env, default 2; 0 switches the freemium off) is the single lever.
 */
import { prisma } from '../../lib/prisma';

export function freeLessonCount(): number {
  const raw = Number.parseInt(process.env.FREE_LESSONS_PER_COURSE ?? '', 10);
  return Number.isFinite(raw) && raw >= 0 && raw <= 5 ? raw : 2;
}

/** Ids of the free lessons of a course, in course order. Empty unless the course is PUBLISHED (drafts are never public). */
export async function freeLessonIds(courseId: string): Promise<string[]> {
  const count = freeLessonCount();
  if (count === 0) return [];
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { status: true } });
  if (course?.status !== 'PUBLISHED') return [];
  const lessons = await prisma.lesson.findMany({
    where: { section: { courseId } },
    orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }, { id: 'asc' }], // id: a stable pick when two order values tie
    select: { id: true },
    take: count + 1,
  });
  // At least ONE lesson stays locked: a course with <= count lessons would otherwise be given away whole.
  return lessons.slice(0, Math.min(count, lessons.length - 1)).map((l) => l.id);
}

export async function isFreeLesson(courseId: string, lessonId: string): Promise<boolean> {
  return (await freeLessonIds(courseId)).includes(lessonId);
}

/** The public shell of a locked lesson: title and length only. */
export function redactLockedLesson<T extends { id: string; title: string; durationSeconds: number | null; order: number }>(lesson: T) {
  return { id: lesson.id, title: lesson.title, durationSeconds: lesson.durationSeconds, order: lesson.order, locked: true as const, completed: false, resources: [] as string[], assignmentPrompt: null, conspectusStatus: null, conspectusKa: null, conspectusEn: null, conspectusRu: null, embedUrl: null, thumbnailUrl: null };
}
