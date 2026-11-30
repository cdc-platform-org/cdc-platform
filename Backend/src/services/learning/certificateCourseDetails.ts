/**
 * Service (courses, live trainings & certificates): the course facts printed on page 2 of the A4 certificate.
 * Exports: loadCourseCertificateDetails.
 * Everything comes from data the course already has (no AI): description, skills, modules in order, lesson count,
 * total video time, teaching language and the date the person enrolled.
 */
import { prisma } from '../../lib/prisma';
import type { CertificateA4Data } from './certificateA4Service';

export type CourseCertificateDetails = Pick<CertificateA4Data, 'description' | 'descriptionEn' | 'skills' | 'modules' | 'lessonCount' | 'totalSeconds' | 'courseLanguage' | 'startDate'>;

export async function loadCourseCertificateDetails(courseId: string, userId: string): Promise<CourseCertificateDetails> {
  const [course, enrollment] = await Promise.all([
    prisma.course.findUnique({
      where: { id: courseId },
      select: {
        description: true, descriptionEn: true, skillsTaught: true, language: true,
        sections: { orderBy: { order: 'asc' }, select: { title: true, titleEn: true, lessons: { select: { durationSeconds: true } } } },
      },
    }),
    prisma.courseEnrollment.findUnique({ where: { userId_courseId: { userId, courseId } }, select: { grantedAt: true } }),
  ]);
  if (!course) return {};
  const lessons = course.sections.flatMap((s) => s.lessons);
  return {
    description: course.description,
    descriptionEn: course.descriptionEn,
    skills: course.skillsTaught,
    modules: course.sections.map((s) => ({ title: s.title, titleEn: s.titleEn })),
    lessonCount: lessons.length,
    totalSeconds: lessons.reduce((sum, l) => sum + (l.durationSeconds ?? 0), 0),
    courseLanguage: course.language,
    startDate: enrollment?.grantedAt ?? null,
  };
}
