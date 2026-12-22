/**
 * Course Mentor Agent — which courses belong to a company (tenant isolation, work.cdc.org.ge).
 * Exports: isCompanyCourse.
 *
 * A course with MentorCourse.organizationId holds a company's confidential material. The rules, and where each one lives:
 *   - its text is never copied to CDC's shared knowledge base: aiaRagIngestion/sources.ts, materialRights/sharing.ts;
 *   - every AI call about it is Azure OpenAI only, never the Gemini fallback: mentorModels.ts (MentorMeter.courseId),
 *     curriculumPlanner.ts, taskService.ts, sources/ocr.ts (ExtractOptions.azureOnly);
 *   - it can never teach a public catalog course: materialRights/library.ts assertLinkableMentorCourse;
 *   - its class code lets nobody in: enrollmentService.joinCourseByCode.
 * Tests: __tests__/companyIsolation.test.ts (behaviour), __tests__/ocr.test.ts (scanned files), __tests__/companyIsolationGuard.test.ts
 * (no new AI call forgets the rule).
 */
import { prisma } from '../../lib/prisma';

/** A course that no longer exists counts as a company's: when we cannot tell whose text this is, the strict rule applies. */
export async function isCompanyCourse(courseId: string): Promise<boolean> {
  const course = await prisma.mentorCourse.findUnique({ where: { id: courseId }, select: { organizationId: true } });
  return !course || course.organizationId !== null;
}
