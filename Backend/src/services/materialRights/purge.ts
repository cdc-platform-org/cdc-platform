/**
 * Trainer material - real deletion: the chunks, the original file in private storage, the shared copy and the consent.
 * Exports: purgeDocument, purgeDocuments, purgeLibrary, purgeUserMaterials.
 *
 * Every path that deletes a document, a mentor course, a catalog course with a library or an account comes here.
 * The consent rows stay (revoked): they are the record of what was agreed and when.
 */
import { prisma } from '../../lib/prisma';
import { getStorage } from '../storage';
import { PRODUCT_FILE_MARKER_SCHEME } from '../storage/azureBlobAdapter';
import { clearRetrievalCache } from '../courseMentorAgent/retrieval';
import { removeCopy, revokeSharing } from './sharing';

/** Deletes the stored original unless another document row still points at the same object (older uploads shared names). */
export async function deleteOriginalFile(storageUrl: string | null): Promise<void> {
  if (!storageUrl?.startsWith(PRODUCT_FILE_MARKER_SCHEME)) return;
  if (await prisma.mentorSourceDocument.count({ where: { storageUrl } })) return;
  try {
    await getStorage('private-media').delete('private-media', storageUrl.slice(PRODUCT_FILE_MARKER_SCHEME.length));
  } catch (err) {
    console.error('[materialRights] original file could not be deleted:', err instanceof Error ? err.message : err);
  }
}

/** false = there is no such document in this (mentor) course. */
export async function purgeDocument(mentorCourseId: string, documentId: string, actorId: string | null): Promise<boolean> {
  if (!(await prisma.mentorSourceDocument.count({ where: { id: documentId, courseId: mentorCourseId } }))) return false;
  await revokeSharing(documentId, actorId);
  // The file address comes from the delete itself: an upload still being processed may record it at any moment.
  const deleted = await prisma.mentorSourceDocument
    .delete({ where: { id: documentId }, select: { storageUrl: true } }) // chunks cascade
    .catch((err: { code?: string }) => {
      if (err.code === 'P2025') return null; // deleted by a parallel request
      throw err;
    });
  // Again, now that the original is gone: an automatic copy (aiaRagIngestion) may have been written since revokeSharing. One
  // written after this line sees that the original no longer exists and removes itself.
  await removeCopy(documentId);
  clearRetrievalCache(mentorCourseId);
  await deleteOriginalFile(deleted?.storageUrl ?? null);
  return true;
}

export async function purgeDocuments(mentorCourseId: string, actorId: string | null): Promise<void> {
  const documents = await prisma.mentorSourceDocument.findMany({ where: { courseId: mentorCourseId }, select: { id: true } });
  for (const { id } of documents) await purgeDocument(mentorCourseId, id, actorId);
}

/** For a deleted catalog course: its private library goes with it. Never throws - the course is already gone. */
export async function purgeLibrary(libraryId: string | null, actorId: string): Promise<void> {
  if (!libraryId) return;
  try {
    await purgeDocuments(libraryId, actorId);
    await prisma.mentorCourse.deleteMany({ where: { id: libraryId } });
  } catch (err) {
    console.error('[materialRights] library purge failed', libraryId, err instanceof Error ? err.message : err);
  }
}

/**
 * Account deletion: every document of every course of this teacher, before the rows cascade away.
 * Returns how many structures were kept: while there is one, the account row must stay (its delete would cascade them).
 */
export async function purgeUserMaterials(userId: string): Promise<number> {
  // A structure that teaches a CDC catalog course (built by a staff member) is the platform's course, not personal material.
  const linked = await prisma.courseAgentConfig.findMany({ where: { mentorCourseId: { not: null } }, select: { mentorCourseId: true } });
  const courses = await prisma.mentorCourse.findMany({
    where: { teacherId: userId, id: { notIn: linked.map((c) => c.mentorCourseId!) } },
    select: { id: true },
  });
  // No audit rows: they would be in the name of the account being deleted and would block its removal.
  for (const { id } of courses) await purgeDocuments(id, null);
  return (await prisma.mentorCourse.count({ where: { teacherId: userId } })) - courses.length;
}
