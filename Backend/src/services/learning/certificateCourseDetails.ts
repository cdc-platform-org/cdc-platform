/**
 * Service (courses, live trainings & certificates): the course facts printed on the A4 certificate.
 * Exports: CourseCertificateDetails, loadCourseCertificateDetails.
 * Everything comes from data the course already has (no AI): description, skills, modules in order, lesson count,
 * total video time, teaching language, the instructor, the date the person enrolled and how the result was assessed
 * (the best passed final-exam attempt, or the course's own completion rule when it has no exam).
 */
import { prisma } from '../../lib/prisma';
import type { CertificateA4Data } from './certificateA4Service';

export type CourseCertificateDetails = Pick<
  CertificateA4Data,
  'description' | 'descriptionEn' | 'skills' | 'modules' | 'lessonCount' | 'totalSeconds' | 'courseLanguage' | 'startDate' | 'format' | 'instructorName' | 'assessment'
>;

export async function loadCourseCertificateDetails(courseId: string, userId: string): Promise<CourseCertificateDetails> {
  const [course, enrollment, exam] = await Promise.all([
    prisma.course.findUnique({
      where: { id: courseId },
      select: {
        description: true, descriptionEn: true, skillsTaught: true, language: true, mentorName: true, deliveryMode: true,
        sections: { orderBy: { order: 'asc' }, select: { title: true, titleEn: true, lessons: { select: { durationSeconds: true } } } },
      },
    }),
    prisma.courseEnrollment.findUnique({ where: { userId_courseId: { userId, courseId } }, select: { grantedAt: true } }),
    prisma.exam.findUnique({
      where: { courseId },
      select: { passingScore: true, attempts: { where: { userId, passed: true }, orderBy: { score: 'desc' }, take: 1, select: { score: true, completedAt: true } } },
    }),
  ]);
  if (!course) return {};
  const lessons = course.sections.flatMap((s) => s.lessons);
  const passed = exam?.attempts[0];
  return {
    description: course.description,
    descriptionEn: course.descriptionEn,
    skills: course.skillsTaught,
    modules: course.sections.map((s) => ({ title: s.title, titleEn: s.titleEn })),
    lessonCount: lessons.length,
    totalSeconds: lessons.reduce((sum, l) => sum + (l.durationSeconds ?? 0), 0),
    courseLanguage: course.language,
    startDate: enrollment?.grantedAt ?? null,
    format: course.deliveryMode === 'AI_AGENT_COURSE' ? 'AI_SELF_PACED' : 'ONLINE',
    instructorName: course.mentorName,
    // A certificate on an exam course exists only after a passed attempt; a course without an exam issues on its
    // completion rule. An exam course with no passed attempt on record (e.g. an older certificate) prints neither.
    assessment: passed && exam
      ? { kind: 'EXAM', score: passed.score, passingScore: exam.passingScore, date: passed.completedAt }
      : exam ? null : { kind: 'COURSE_COMPLETION' },
  };
}
