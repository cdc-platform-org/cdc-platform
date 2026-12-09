/**
 * English voice practice - which lesson the practice is about, read on the SERVER (the browser only sends the lesson id), with the
 * same access rules as the lesson itself:
 *   - PERSONAL: a "Lego Aia" personal-course lesson (personalCourses/lessonService loadLesson + assertLearnable: own course only,
 *     not locked, not finished);
 *   - COURSE: a catalog lesson of a ready-made / catalog course (courseAgent/progressBridge assertCatalogCourseAccess: enrollment,
 *     pass or trial), with the AI teacher's objectives and topics of that lesson when it has them.
 * Only English courses get voice practice (409 NOT_ENGLISH otherwise), so the endpoint is not a free general-purpose chat.
 * Exports: VoiceSource, VoiceLesson, loadVoiceLesson.
 */
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from '../courseMentorAgent/types';
import { assertCatalogCourseAccess } from '../courseAgent/progressBridge';
import { assertLearnable, loadLesson } from '../personalCourses/lessonService';
import { lessonContentSchema } from '../personalCourses/types';
import { isEnglishCourse } from './scenario';

export type VoiceSource = { kind: 'PERSONAL' | 'COURSE'; lessonId: string };

export interface VoiceLesson {
  courseTitle: string;
  lessonTitle: string;
  /** 1-based position of the lesson in its course. */
  lessonNumber: number;
  /** What the lesson teaches, clipped: the model sees it as fenced data. */
  text: string;
}

const TEXT_MAX = 4000;
const clip = (parts: Array<string | null | undefined>) => parts.filter(Boolean).join('\n').slice(0, TEXT_MAX);

async function personalLesson(userId: string, lessonId: string): Promise<VoiceLesson & { english: boolean }> {
  const lesson = await loadLesson(userId, lessonId);
  await assertLearnable(userId, lesson);
  const parsed = lesson.content ? lessonContentSchema.safeParse(lesson.content) : null;
  if (!parsed?.success) throw new CourseMentorError(409, 'Open the lesson first.', 'LESSON_NOT_OPENED');
  const c = parsed.data;
  return {
    courseTitle: lesson.course.title,
    lessonTitle: lesson.title,
    lessonNumber: lesson.orderIndex + 1,
    text: clip([lesson.title, lesson.objective, c.explanation, ...c.keyPoints, c.practice.title, c.practice.instructions]),
    english: isEnglishCourse([lesson.course.title, lesson.course.goal, lesson.module.title, lesson.title]),
  };
}

async function catalogLesson(userId: string, lessonId: string): Promise<VoiceLesson & { english: boolean }> {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { id: true, title: true, titleEn: true, assignmentPrompt: true, assignmentPromptEn: true, conspectusEn: true, section: { select: { courseId: true, course: { select: { title: true, description: true, category: true } } } } },
  });
  if (!lesson) throw new CourseMentorError(404, 'No such lesson.', 'NOT_FOUND');
  const course = lesson.section.course;
  await assertCatalogCourseAccess(userId, lesson.section.courseId);
  const [ordered, mentor] = await Promise.all([
    prisma.lesson.findMany({ where: { section: { courseId: lesson.section.courseId } }, orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }, { id: 'asc' }], select: { id: true } }),
    prisma.mentorLesson.findFirst({ where: { catalogLessonId: lessonId }, select: { objectives: true, topics: true } }),
  ]);
  return {
    courseTitle: course.title,
    lessonTitle: lesson.title,
    lessonNumber: ordered.findIndex((l) => l.id === lessonId) + 1,
    text: clip([lesson.title, lesson.titleEn, ...(mentor?.objectives ?? []), ...(mentor?.topics ?? []), lesson.assignmentPrompt, lesson.assignmentPromptEn, lesson.conspectusEn]),
    english: isEnglishCourse([course.title, course.category, course.description, lesson.title, lesson.titleEn]),
  };
}

export async function loadVoiceLesson(userId: string, source: VoiceSource): Promise<VoiceLesson> {
  const { english, ...lesson } = source.kind === 'PERSONAL' ? await personalLesson(userId, source.lessonId) : await catalogLesson(userId, source.lessonId);
  if (!english) throw new CourseMentorError(409, 'Voice practice is for English courses.', 'NOT_ENGLISH');
  return lesson;
}
