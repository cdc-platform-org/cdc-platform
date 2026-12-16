/** localizeCourseImages: only missing English twins are made, never overwritten, and a total failure is an error. */
jest.mock('../../../lib/prisma', () => ({ prisma: { course: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), updateMany: jest.fn() } } }));
jest.mock('../../ai/bannerLocalize', () => {
  class BannerLocalizeError extends Error { constructor(public status: number, m: string) { super(m); } }
  return { BannerLocalizeError, localizeBannerToEnglish: jest.fn() };
});
import { prisma } from '../../../lib/prisma';
import { localizeBannerToEnglish, BannerLocalizeError } from '../../ai/bannerLocalize';
import { localizeCourseImages } from '../localizeImages';

const c = (prisma as any).course;
const gen = localizeBannerToEnglish as jest.Mock;
beforeEach(() => { jest.clearAllMocks(); c.findUniqueOrThrow.mockResolvedValue({ thumbnailUrlEn: 'https://cdn/t-en', coverImageUrlEn: null }); });

it('makes only the missing twin from the Georgian image and fills only an empty field', async () => {
  c.findUnique.mockResolvedValue({ thumbnailUrl: 'https://cdn/t', coverImageUrl: 'https://cdn/c', thumbnailUrlEn: 'https://cdn/t-en', coverImageUrlEn: null });
  gen.mockResolvedValue({ url: 'https://cdn/c-en', texts: {} });
  const out = await localizeCourseImages('c1');
  expect(gen).toHaveBeenCalledTimes(1);
  expect(gen).toHaveBeenCalledWith('https://cdn/c');
  expect(c.updateMany).toHaveBeenCalledWith({ where: { id: 'c1', coverImageUrlEn: null }, data: { coverImageUrlEn: 'https://cdn/c-en' } });
  expect(out.made).toBe(1);
});

it('refuses when there is nothing to do', async () => {
  c.findUnique.mockResolvedValue({ thumbnailUrl: null, coverImageUrl: null, thumbnailUrlEn: null, coverImageUrlEn: null });
  await expect(localizeCourseImages('c1')).rejects.toMatchObject({ status: 409 });
  expect(gen).not.toHaveBeenCalled();
});

it('fails with the service message when the first image fails; nothing is saved', async () => {
  c.findUnique.mockResolvedValue({ thumbnailUrl: 'https://cdn/t', coverImageUrl: null, thumbnailUrlEn: null, coverImageUrlEn: null });
  gen.mockRejectedValue(new BannerLocalizeError(503, 'not configured'));
  await expect(localizeCourseImages('c1')).rejects.toMatchObject({ status: 503 });
  expect(c.updateMany).not.toHaveBeenCalled();
});

it('keeps the first image when the second fails', async () => {
  c.findUnique.mockResolvedValue({ thumbnailUrl: 'https://cdn/t', coverImageUrl: 'https://cdn/c', thumbnailUrlEn: null, coverImageUrlEn: null });
  gen.mockResolvedValueOnce({ url: 'https://cdn/t-en', texts: {} }).mockRejectedValueOnce(new BannerLocalizeError(502, 'x'));
  const out = await localizeCourseImages('c1');
  expect(out.made).toBe(1);
  expect(c.updateMany).toHaveBeenCalledTimes(1);
});
