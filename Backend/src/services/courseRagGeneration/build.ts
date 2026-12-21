/**
 * Course generation from knowledge sources - "Build Full Course": the previewed syllabus becomes catalog sections and lessons.
 * Exports: buildCourseFromPreview, assertBuildable, ragLessonDraft, citedSourceIds.
 *
 * What is written, in one transaction: new sections AFTER the existing ones (nothing the admin made by hand, "+ Add section"
 * included, is changed or deleted) and their lessons, each with a length estimated from its outline (learning/lessonDuration.ts)
 * and its outline, key terms, quick checks and source citations in Lesson.generatedContent.ragDraft (admin-only JSON).
 * What is NOT written: quiz / assignment answer keys (generatedContent[lang]), Mastery Drill banks, the Exam. Those keep their own
 * pipelines, so drafted text can never turn into an answer key or a grade. Slides, video, quiz and assignments are made afterwards with
 * the editor's existing "Generate whole course" button (learning/lessonGenerationJobs.ts), which for these lessons writes only from
 * the documents cited in the ragDraft (lessonGrounding.ts).
 * Guards: not for a PUBLISHED course (learners would see half-made lessons at once), each preview builds once, one build per course
 * at a time, and every cited source must still be verified at build time.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { estimateLessonSeconds } from '../learning/lessonDuration';
import { claimPreviewForBuild, releasePreviewClaim } from './previewStore';
import { resolveSources } from './sourceStatus';
import { CourseRagError, DraftLesson, RagLessonDraft, SyllabusDraft } from './types';

const building = new Set<string>();

const lessonRefs = (lesson: DraftLesson) => [...lesson.sources, ...lesson.keyTerms.flatMap((t) => t.sources), ...lesson.quickChecks.flatMap((q) => q.sources)];

/** Every source id the syllabus cites (only these must still be verified when it is built). */
export function citedSourceIds(draft: Pick<SyllabusDraft, 'sections'>): Set<string> {
  return new Set(draft.sections.flatMap((s) => s.lessons.flatMap(lessonRefs)));
}

export function ragLessonDraft(draft: SyllabusDraft, lesson: DraftLesson): RagLessonDraft {
  const cited = new Set(lessonRefs(lesson));
  return {
    version: 1,
    previewId: draft.previewId,
    generatedAt: draft.createdAt,
    language: draft.language,
    mode: draft.mode,
    outline: lesson.outline,
    objectives: lesson.objectives,
    keyTerms: lesson.keyTerms,
    quickChecks: lesson.quickChecks,
    sources: draft.sources.filter((s) => cited.has(s.id)).map(({ excerpt, ...source }) => ({ ...source, anchor: excerpt })),
  };
}

/** Learners would see half-made lessons of a live course at once: a PUBLISHED course is moved back to draft first. */
export function assertBuildable(course: { status: string }): void {
  if (course.status === 'PUBLISHED') {
    throw new CourseRagError(409, 'The course is published: move it back to draft before building it from knowledge sources.', 'COURSE_PUBLISHED');
  }
}

export async function buildCourseFromPreview(draft: SyllabusDraft): Promise<{ sectionsCreated: number; lessonsCreated: number; sectionIds: string[] }> {
  const course = await prisma.course.findUnique({ where: { id: draft.courseId }, select: { status: true } });
  if (!course) throw new CourseRagError(404, 'Course not found.', 'COURSE_NOT_FOUND');
  assertBuildable(course);
  // Verified when the preview was made is not enough: a document unpublished since then must not reach the course.
  // Nor may text drafted from a version that was replaced meanwhile. A newer version that only waits for its check changes nothing.
  const cited = citedSourceIds(draft);
  const { statuses } = await resolveSources(draft.sources.filter((s) => cited.has(s.id)));
  if (statuses.some((s) => s.state === 'removed' || s.state === 'replaced')) {
    throw new CourseRagError(409, 'Some sources of this preview are no longer published. Generate the preview again.', 'SOURCES_CHANGED');
  }
  if (building.has(draft.courseId)) throw new CourseRagError(409, 'A build is already running for this course.', 'BUILD_RUNNING');
  if (!claimPreviewForBuild(draft.previewId)) throw new CourseRagError(409, 'This preview was already built or has expired. Generate it again.', 'ALREADY_BUILT');

  building.add(draft.courseId);
  try {
    return await prisma.$transaction(
      async (tx) => {
        const last = await tx.courseSection.aggregate({ where: { courseId: draft.courseId }, _max: { order: true } });
        let order = (last._max.order ?? -1) + 1;
        const sectionIds: string[] = [];
        let lessonsCreated = 0;
        for (const section of draft.sections) {
          const created = await tx.courseSection.create({
            data: { courseId: draft.courseId, title: section.title, titleEn: draft.language === 'en' ? section.title : null, order: order++ },
            select: { id: true },
          });
          sectionIds.push(created.id);
          for (const [i, lesson] of section.lessons.entries()) {
            await tx.lesson.create({
              data: {
                sectionId: created.id,
                title: lesson.title,
                titleEn: draft.language === 'en' ? lesson.title : null,
                order: i,
                durationSeconds: estimateLessonSeconds({ kind: 'LEARN', objectives: lesson.objectives, topics: lesson.outline, texts: lesson.keyTerms.map((t) => t.definition) }),
                generatedContent: { ragDraft: ragLessonDraft(draft, lesson) } as unknown as Prisma.InputJsonValue,
              },
              select: { id: true },
            });
            lessonsCreated++;
          }
        }
        return { sectionsCreated: sectionIds.length, lessonsCreated, sectionIds };
      },
      { timeout: 60_000 }
    );
  } catch (err) {
    releasePreviewClaim(draft.previewId);
    throw err;
  } finally {
    building.delete(draft.courseId);
  }
}
