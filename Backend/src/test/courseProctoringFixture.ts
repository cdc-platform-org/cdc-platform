/**
 * Test fixture for the Focus Guard suites: an AI-agent course (guard on) with one AI lesson and an enrolled learner, plus a
 * live workshop for the "never guarded" case. Real database rows, random suffixes.
 */
import { randomUUID } from 'crypto';
import { prisma } from '../lib/prisma';
import { createUser } from './factories';

// An AI-agent course with one AI lesson, plus a live workshop for the "never guarded" case.
export async function createFixture(maxWarnings = 3) {
  // An admin teacher passes the course-mentor tool access check (assertCourseServing) without a subscription.
  const teacher = await createUser({ adminRole: 'SUPER_ADMIN' });
  const suffix = randomUUID().slice(0, 8);
  const course = await prisma.course.create({
    data: {
      title: `AI course ${suffix}`, description: 'Integration test fixture course.', category: 'AI', lessons: [], originalPrice: 1000, status: 'PUBLISHED',
      deliveryMode: 'AI_AGENT_COURSE', proctoringEnabled: true, proctoringMaxWarnings: maxWarnings,
    },
  });
  const mentorCourse = await prisma.mentorCourse.create({
    data: {
      teacherId: teacher.id, title: 'Mentor side', audience: 'adults', goals: 'learn', startDate: new Date('2026-12-01'), endDate: new Date('2026-12-31'),
      weekdays: [1], minutesPerLesson: 30, taskTypes: [], excludedDates: [], status: 'ACTIVE', joinCode: `T${randomUUID().replace(/-/g, '').slice(0, 9).toUpperCase()}`,
    },
  });
  const mentorModule = await prisma.mentorModule.create({ data: { courseId: mentorCourse.id, position: 1, title: 'M1', summary: 's', weight: 1 } });
  const lesson = await prisma.mentorLesson.create({
    data: { courseId: mentorCourse.id, moduleId: mentorModule.id, position: 1, date: new Date('2026-12-01'), title: 'Lesson 1', objectives: ['o'], topics: ['t'], plan: {}, sourceChunkIds: [] },
  });
  await prisma.courseAgentConfig.create({ data: { courseId: course.id, mentorCourseId: mentorCourse.id, topic: 'A topic that is long enough for the config' } });
  const learner = await createUser();
  await prisma.courseEnrollment.create({ data: { userId: learner.id, courseId: course.id } });
  const live = await prisma.course.create({
    data: { title: `Live ${suffix}`, description: 'Integration test fixture live course.', category: 'AI', lessons: [], originalPrice: 1000, status: 'PUBLISHED' },
  });
  return { course, mentorCourse, lesson, learner, live, teacher };
}
