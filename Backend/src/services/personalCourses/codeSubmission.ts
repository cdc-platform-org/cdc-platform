/**
 * Personal courses - the Code Studio hand-in of a lesson (POST /api/personal-courses/lessons/:lessonId/code-submission).
 * Hybrid storage, to keep the server cheap: while the learner types, the browser keeps every change in localStorage
 * (Frontend components/courses/codeStudio/codeDraft.ts, no request at all); only "submit the assignment" lands here and
 * overwrites the lesson's single stored submission. Size and shape are checked in schemas/personalCourseSchemas.ts.
 * The code is stored as text and never executed or rendered on the server.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { CodeSubmission, codeBytes } from '../../schemas/personalCourseSchemas';
import { assertLearnable, loadLesson } from './lessonService';
import { PersonalCourseError } from './types';

export async function submitCode(userId: string, lessonId: string, code: CodeSubmission, now = new Date()) {
  const lesson = await loadLesson(userId, lessonId);
  // A finished (read-only) or locked course takes no new work, like the quiz.
  await assertLearnable(userId, lesson);
  if (!lesson.contentAt) throw new PersonalCourseError(409, 'Open the lesson first.', 'LESSON_NOT_OPENED');
  const bytes = codeBytes(code);
  await prisma.personalCourseLesson.update({
    where: { id: lessonId },
    data: { codeSubmission: { html: code.html, css: code.css, js: code.js, bytes } as Prisma.InputJsonValue, codeSubmittedAt: now },
  });
  await prisma.personalCourse.update({ where: { id: lesson.courseId }, data: { lastActivityAt: now } });
  return { submittedAt: now.toISOString(), bytes };
}
