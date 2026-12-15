/**
 * The database and Bunny side of per-language lesson videos; the pure rules are in lessonVideos.ts.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { deleteBunnyVideo, getBunnyVideoTitle } from '../integrations/bunnyStreamService';
import { lessonVideoIds } from './lessonVideos';

/**
 * Records the language of a default video made before languages were stored. Earlier AI renders were mostly
 * English and carry "[EN]" / "[KA]" in their Bunny title; anything untagged keeps counting as Georgian.
 */
export async function recordDefaultLanguage(lessonId: string): Promise<void> {
  const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, select: { bunnyVideoId: true, generatedContent: true } });
  const id = lesson?.bunnyVideoId;
  if (!lesson || !id) return;
  const content = (lesson.generatedContent ?? {}) as Record<string, Record<string, unknown> | undefined>;
  if (content.ka?.videoId === id || content.en?.videoId === id) return;

  const tag = (await getBunnyVideoTitle(id).catch(() => null))?.match(/\[(EN|KA)\]\s*$/)?.[1];
  if (!tag) return;
  const language = tag === 'EN' ? 'en' : 'ka';
  if (lessonVideoIds(lesson)[language] && content[language]?.videoId) return;
  await prisma.lesson.update({
    where: { id: lessonId },
    data: { generatedContent: { ...content, [language]: { ...content[language], videoId: id } } as Prisma.InputJsonValue },
  });
}

const referencing = (id: string): Prisma.LessonWhereInput[] => [
  { bunnyVideoId: id },
  { generatedContent: { path: ['ka', 'videoId'], equals: id } },
  { generatedContent: { path: ['en', 'videoId'], equals: id } },
];

/**
 * Whether a mentor may point a lesson at this video: it is already used in their courses and in nobody else's.
 * All courses share one Bunny library and any player shows its id, so knowing an id proves nothing.
 */
export async function mentorOwnsVideo(videoId: string, mentorId: string): Promise<boolean> {
  const owners = await prisma.course.findMany({
    where: { sections: { some: { lessons: { some: { OR: referencing(videoId) } } } } },
    select: { instructorId: true },
  });
  return owners.length > 0 && owners.every((course) => course.instructorId === mentorId);
}

/** Deletes Bunny videos no other lesson points to (an id can be pasted into a second lesson by hand). */
export async function deleteUnusedBunnyVideos(videoIds: string[], exceptLessonId: string): Promise<void> {
  for (const id of videoIds) {
    const usedElsewhere = await prisma.lesson.count({ where: { id: { not: exceptLessonId }, OR: referencing(id) } });
    if (!usedElsewhere) await deleteBunnyVideo(id).catch(() => {});
  }
}
