/**
 * Course Mentor Agent — the long-form theory page of a lesson.
 * Exports: getLessonTheory, countWords, MIN_THEORY_WORDS.
 *
 * The tutor chat teaches in short Socratic turns; this is the reference chapter the student reads next to it:
 * 800-1200 words with headings, worked examples and common pitfalls. It is written once per lesson and language by
 * the main model, cached in MentorLesson.theory ({ <locale>: markdown }) and then served free to every student.
 */
import { prisma } from '../../lib/prisma';
import { chatWithMain } from './mentorModels';
import { consumeUsage } from './usageLimits';
import { loadLessonContext } from './lessonRunner';
import { buildTheoryPrompt } from './prompts/tutorPrompts';
import { assertCourseServing } from './enrollmentService';
import { assertLinkedCourseAccess } from '../courseAgent/progressBridge';
import { assertLessonNotPaused } from '../courseProctoring/eventLog';
import { requireSeat } from './seats/seatAccess';
import { CourseMentorError } from './types';

export const MIN_THEORY_WORDS = 600; // asked for 800-1200; under this the model gave a summary, so it is retried once
const MAX_THEORY_CHARS = 20_000;

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export async function getLessonTheory(studentId: string, sessionId: string): Promise<{ theory: string; words: number }> {
  const session = await prisma.mentorLessonSession.findUnique({ where: { id: sessionId }, include: { enrollment: { select: { studentId: true, courseId: true } } } });
  if (!session || session.enrollment.studentId !== studentId) throw new CourseMentorError(404, 'Lesson session not found.', 'NOT_FOUND');
  await assertCourseServing(session.enrollment.courseId);
  await assertLinkedCourseAccess(studentId, session.enrollment.courseId);
  const seat = await requireSeat(studentId, session.enrollment.courseId); // no pass / school seat: no theory page, and its AI cost counts against the seat's own ceiling
  const locale = session.locale;

  const cached = async (): Promise<string | null> => {
    const row = await prisma.mentorLesson.findUniqueOrThrow({ where: { id: session.lessonId }, select: { theory: true } });
    const map = (row.theory ?? {}) as Record<string, string>;
    return typeof map[locale] === 'string' && map[locale] ? map[locale] : null;
  };
  const hit = await cached();
  if (hit) return { theory: hit, words: countWords(hit) };

  await assertLessonNotPaused(studentId, session.enrollment.courseId, session.lessonId); // generating costs an AI call
  await consumeUsage(studentId, 'aiCalls', { tier: seat.limits });
  const ctx = await loadLessonContext(session.enrollmentId, session.lessonId, locale, 6);
  const meter = { userId: studentId, kind: 'CHAT' as const, courseId: session.enrollment.courseId };
  const ask = () => chatWithMain([{ role: 'system', content: buildTheoryPrompt(ctx) }, { role: 'user', content: 'Write the theory page now.' }], 3600, meter);
  let text = (await ask()).trim();
  if (countWords(text) < MIN_THEORY_WORDS) {
    const retry = (await ask()).trim();
    if (countWords(retry) > countWords(text)) text = retry;
  }
  if (!text) throw new CourseMentorError(502, 'The theory could not be written. Please try again.', 'THEORY_FAILED');
  text = text.slice(0, MAX_THEORY_CHARS);

  // First writer wins: re-read inside a transaction so two students opening the lesson together store one version.
  const stored = await prisma.$transaction(async (tx) => {
    const row = await tx.mentorLesson.findUniqueOrThrow({ where: { id: session.lessonId }, select: { theory: true } });
    const map = (row.theory ?? {}) as Record<string, string>;
    if (map[locale]) return map[locale];
    await tx.mentorLesson.update({ where: { id: session.lessonId }, data: { theory: { ...map, [locale]: text } } });
    return text;
  });
  return { theory: stored, words: countWords(stored) };
}
