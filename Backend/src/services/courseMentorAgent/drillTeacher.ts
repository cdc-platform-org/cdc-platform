/**
 * Mastery Drill — the teacher's view of a lesson's question bank: every question with its key and how often learners got
 * it right, and hiding (retiring) a question. A hidden question is never shown again but keeps its answer history.
 * Exports: listLessonBank, setBankItemStatus.
 */
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from './types';
import { assertTeacherOwnsCourse } from './courseService';

export async function listLessonBank(teacherId: string, courseId: string, lessonId: string) {
  await assertTeacherOwnsCourse(teacherId, courseId);
  const banks = await prisma.mentorQuestionBank.findMany({
    where: { courseId, lessonId },
    select: {
      id: true, locale: true, status: true, generatedAt: true, error: true,
      items: {
        orderBy: [{ topic: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, topic: true, type: true, content: true, answerKey: true, explanation: true, sourceExcerpt: true, difficulty: true, examOnly: true, status: true, timesShown: true, timesCorrect: true },
      },
    },
  });
  return { banks };
}

export async function setBankItemStatus(teacherId: string, courseId: string, itemId: string, status: 'ACTIVE' | 'RETIRED') {
  await assertTeacherOwnsCourse(teacherId, courseId);
  const updated = await prisma.mentorQuestionItem.updateMany({ where: { id: itemId, courseId }, data: { status } });
  if (updated.count !== 1) throw new CourseMentorError(404, 'Question not found.', 'NOT_FOUND');
  if (status === 'RETIRED') {
    // A question open on a learner's screen is closed, so the next request serves another one.
    await prisma.mentorDrillCard.updateMany({ where: { itemId, openedAt: { not: null } }, data: { openedAt: null } });
  }
  return { itemId, status };
}
