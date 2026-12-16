/**
 * Which course image a visitor sees. Georgian site -> the Georgian image, every other language -> the English twin; an empty
 * one falls back to the other (same rule as the Aia banner and the AI-tool cards). Card = thumbnail first, hero = cover first.
 */
interface CourseImages { thumbnailUrl?: string | null; coverImageUrl?: string | null; thumbnailUrlEn?: string | null; coverImageUrlEn?: string | null }

const clean = (v: string | null | undefined) => v?.trim() || undefined;
const pick = (ka: string | null | undefined, en: string | null | undefined, lang: string) => (lang === 'ka' ? clean(ka) ?? clean(en) : clean(en) ?? clean(ka));

export function courseCardImage(c: CourseImages, lang: string): string | undefined {
  return pick(c.thumbnailUrl, c.thumbnailUrlEn, lang) ?? pick(c.coverImageUrl, c.coverImageUrlEn, lang);
}
export function courseHeroImage(c: CourseImages, lang: string): string | undefined {
  return pick(c.coverImageUrl, c.coverImageUrlEn, lang) ?? pick(c.thumbnailUrl, c.thumbnailUrlEn, lang);
}
