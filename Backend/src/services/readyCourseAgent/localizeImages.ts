/**
 * Ready-made course agent - the English twins of a course's card image and hero image, made from the Georgian ones
 * (services/ai/bannerLocalize.ts). Exports: localizeCourseImages.
 * Started by the admin with one button (POST /api/admin/ready-courses/:id/localize-images), never by publish: publishing stays
 * deterministic and an image call costs money. Only the missing twins are made; an existing English image is never replaced.
 */
import { prisma } from '../../lib/prisma';
import { BannerLocalizeError, localizeBannerToEnglish } from '../ai/bannerLocalize';
import { ReadyCourseError } from './types';

export interface LocalizedImages { thumbnailUrlEn: string | null; coverImageUrlEn: string | null; made: number }

export async function localizeCourseImages(courseId: string): Promise<LocalizedImages> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { thumbnailUrl: true, coverImageUrl: true, thumbnailUrlEn: true, coverImageUrlEn: true },
  });
  if (!course) throw new ReadyCourseError(404, 'Course not found.');
  const jobs = (['thumbnailUrl', 'coverImageUrl'] as const).filter((k) => course[k] && !course[`${k}En`]);
  if (jobs.length === 0) throw new ReadyCourseError(409, 'Nothing to do: upload a Georgian image first, or the English ones already exist.', 'NO_IMAGE_TO_LOCALIZE');

  const made: Partial<Record<'thumbnailUrlEn' | 'coverImageUrlEn', string>> = {};
  for (const key of jobs) {
    try {
      const out = await localizeBannerToEnglish(course[key] as string);
      made[`${key}En`] = out.url;
    } catch (err) {
      // A config or service failure stops the whole run with its message; images already made are still saved below.
      if (!(err instanceof BannerLocalizeError) || Object.keys(made).length === 0) throw new ReadyCourseError(err instanceof BannerLocalizeError ? err.status : 502, err instanceof Error ? err.message : 'English banner generation failed.');
      break;
    }
  }
  // Only fill what is still empty now, so an English image the admin uploaded in the meantime is not overwritten.
  for (const [field, url] of Object.entries(made)) {
    await prisma.course.updateMany({ where: { id: courseId, [field]: null }, data: { [field]: url } });
  }
  const after = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { thumbnailUrlEn: true, coverImageUrlEn: true } });
  return { ...after, made: Object.keys(made).length };
}
