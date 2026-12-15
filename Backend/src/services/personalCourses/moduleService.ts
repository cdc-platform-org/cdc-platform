/**
 * Personal courses - growing a course the learner already has: add ONE new module at the end of it.
 * Exports: addModule.
 *
 * Order of work (same posture as courseService.createCourse): check the plan and the course (deterministic, nothing is paid for a refusal) ->
 * ONE metered AI call writes the module from the course as it is now (generation.buildModule) -> only then ONE transaction under the
 * course row lock appends the module and its lessons AFTER the current last ones and recomputes the progress. A failed or rate-limited
 * AI call leaves the course exactly as it was; finished lessons, quiz scores and the mentor chats are never touched.
 * No schema change: the module and lesson rows are the ones createCourse writes (orderIndex continues after the last one).
 */
import { prisma } from '../../lib/prisma';
import { getCourseDetail, ownedCourse } from './board';
import { buildModule } from './generation';
import { recordGoalGap } from './knowledge';
import { resolvePersonalPlan } from './plan';
import { planRequired } from './placement';
import { LIMITS, PersonalCourseError } from './types';

const closed = () => new PersonalCourseError(409, 'This course is no longer open.', 'COURSE_CLOSED');
const tooBig = () => new PersonalCourseError(409, 'This course already has the most modules or lessons a course can hold.', 'COURSE_FULL');

export async function addModule(userId: string, courseId: string, topic: string, now = new Date()) {
  const course = await ownedCourse(userId, courseId);
  if (course.status !== 'ACTIVE') throw closed();
  const plan = await resolvePersonalPlan(userId, now);
  if (plan.tier === 'NONE') throw planRequired();
  // A syllabus preview (idea) or a course the pass no longer covers is read-only: growing it would spend AI on something that cannot be learned.
  if (course.priority === 'BACKLOG' || (plan.tier !== 'MONTHLY' && course.priority === 'ACTIVE')) {
    throw new PersonalCourseError(403, 'Move this course into focus before adding to it.', 'LOCKED');
  }

  const modules = await prisma.personalCourseModule.findMany({
    where: { courseId },
    orderBy: { orderIndex: 'asc' },
    select: { title: true, lessons: { orderBy: { orderIndex: 'asc' }, select: { title: true } } },
  });
  const lessonTotal = modules.reduce((n, m) => n + m.lessons.length, 0);
  // Fail fast (also re-checked under the lock below): the cap is checked BEFORE the model is called.
  if (modules.length >= LIMITS.maxModulesPerCourse || lessonTotal + 2 > LIMITS.maxLessonsPerCourse) throw tooBig();

  const { module: written, passages } = await buildModule(
    userId,
    { goal: course.goal, experienceLevel: course.experienceLevel, experienceNote: course.experienceNote, language: course.language, daysLeft: null, deadlineNote: null },
    { title: course.title, summary: course.summary, modules: modules.map((m) => ({ title: m.title, lessons: m.lessons.map((l) => l.title) })) },
    topic,
  );
  if (passages.length === 0) await recordGoalGap(topic, course.language, [written.title]);

  await prisma.$transaction(async (tx) => {
    // Same row lock as "mark a lesson done": a lesson finished at the same instant is counted, and the status is re-read.
    await tx.$queryRaw`SELECT "id" FROM "personal_courses" WHERE "id" = ${courseId} FOR UPDATE`;
    const open = await tx.personalCourse.findFirst({ where: { id: courseId, userId, status: 'ACTIVE' }, select: { id: true } });
    if (!open) throw closed();
    const [moduleCount, lastModule, lastLesson] = await Promise.all([
      tx.personalCourseModule.count({ where: { courseId } }),
      tx.personalCourseModule.findFirst({ where: { courseId }, orderBy: { orderIndex: 'desc' }, select: { orderIndex: true } }),
      tx.personalCourseLesson.findFirst({ where: { courseId }, orderBy: { orderIndex: 'desc' }, select: { orderIndex: true } }),
    ]);
    const lessons = written.lessons.slice(0, Math.max(0, LIMITS.maxLessonsPerCourse - (await tx.personalCourseLesson.count({ where: { courseId } }))));
    if (moduleCount >= LIMITS.maxModulesPerCourse || lessons.length < 1) throw tooBig();

    const mod = await tx.personalCourseModule.create({ data: { courseId, orderIndex: (lastModule?.orderIndex ?? -1) + 1, title: written.title, summary: written.summary } });
    let order = (lastLesson?.orderIndex ?? -1) + 1;
    await tx.personalCourseLesson.createMany({
      data: lessons.map((l) => ({ courseId, moduleId: mod.id, orderIndex: order++, title: l.title, objective: l.objective, minutes: l.minutes })),
    });
    const [total, done] = await Promise.all([tx.personalCourseLesson.count({ where: { courseId } }), tx.personalCourseLesson.count({ where: { courseId, completedAt: { not: null } } })]);
    await tx.personalCourse.update({ where: { id: courseId }, data: { progressPercent: total ? Math.round((done / total) * 100) : 0, lastActivityAt: now } });
  }, { timeout: 15_000 });

  return getCourseDetail(userId, courseId, now);
}
