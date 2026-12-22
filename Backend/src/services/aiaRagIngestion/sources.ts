/**
 * Aia RAG auto-ingestion - the upload hooks: turn a tool's freshly processed material into an AiaRagMaterial and queue it.
 * Exports: queueMentorDocumentSync, queueIakoKnowledgeSync, iakoSourceKey.
 * Callers:
 *   - courseMentorAgent/documentIngestion.ts: a teacher's file / link / pasted text became READY (Course Mentor
 *     /api/course-mentor and the trainer's course material /api/instructor/courses/:id/materials share that pipeline).
 *     Only the three upload entry points ask for it: the ready-made course agent and the Startup English seed feed that
 *     pipeline WITH knowledge-base text, which must not be copied back into the knowledge base.
 *   - iako/iakoKnowledgeService.ts: an admin uploaded a knowledge file to an IAKO assistant profile.
 * Deleting the original removes the copy: materialRights/purge.ts (mentor documents, via revokeSharing) and
 * iakoKnowledgeService.deleteKnowledgeSource (removeAutoIngested).
 */
import { prisma } from '../../lib/prisma';
import { queueAiaRagIngestion, type IngestOutcome } from './ingest';

const extensionOf = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? 'file').toLowerCase();

export function queueMentorDocumentSync(input: { documentId: string; mentorCourseId: string; kind: 'file' | 'url' | 'text'; title: string; text: string }): Promise<IngestOutcome | null> {
  return queueAiaRagIngestion(async () => {
    const [course, toolkit] = await Promise.all([
      prisma.mentorCourse.findUnique({ where: { id: input.mentorCourseId }, select: { teacherId: true, title: true, organizationId: true } }),
      // A trainer's private course library (CourseToolkit.libraryId) is named after its catalog course.
      prisma.courseToolkit.findUnique({ where: { libraryId: input.mentorCourseId }, select: { course: { select: { title: true } } } }),
    ]);
    // A company's material stays in its own course (courseMentorAgent/companyCourse.ts), whoever uploaded it.
    if (!course || course.organizationId !== null) return null;
    return {
      sourceTool: toolkit ? 'teacher-toolkit' : 'course-mentor',
      sourceKey: input.documentId,
      containerId: input.mentorCourseId,
      courseTitle: toolkit?.course.title ?? course.title,
      materialTitle: input.title,
      fileType: input.kind === 'file' ? extensionOf(input.title) : input.kind,
      uploadedById: course.teacherId,
      text: input.text,
      stillExists: async () => (await prisma.mentorSourceDocument.count({ where: { id: input.documentId } })) > 0,
    };
  });
}

export const iakoSourceKey = (profileId: string, sourceFilename: string) => `iako-profile:${profileId}:${sourceFilename}`;

export function queueIakoKnowledgeSync(input: { profileId: string; sourceFilename: string; uploadedById: string; text: string }): Promise<IngestOutcome | null> {
  return queueAiaRagIngestion(async () => {
    const profile = await prisma.iakoAssistantProfile.findUnique({ where: { id: input.profileId }, select: { name: true } });
    if (!profile) return null;
    return {
      sourceTool: 'iako-profile',
      sourceKey: iakoSourceKey(input.profileId, input.sourceFilename),
      containerId: input.profileId,
      courseTitle: profile.name,
      materialTitle: input.sourceFilename,
      fileType: extensionOf(input.sourceFilename),
      uploadedById: input.uploadedById,
      text: input.text,
      stillExists: async () => (await prisma.iakoKnowledgeDocument.count({ where: { profileId: input.profileId, sourceFilename: input.sourceFilename } })) > 0,
    };
  });
}
