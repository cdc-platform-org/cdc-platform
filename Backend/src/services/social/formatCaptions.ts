/**
 * Captions for the format drafts (carousel / reel / story): a scroll-stopping
 * hook as the first line, one value line, one CTA line, 5-12 hashtags, in the
 * post's locale. gpt mini tier through the AI gateway (productAgent/ai
 * writeJson), Zod-validated; any failure falls back to a deterministic
 * caption so drafting never stops on the model. No emoji (brand rule):
 * stripped even if the model adds some.
 * Exports: writeFormatCaption, fallbackCaption, stripEmoji, FormatCaption.
 */
import { z } from 'zod';
import { RunCost, writeJson } from '../productAgent/ai';
import type { Locale } from '../brandKit/config';
import { cleanTitle } from '../brandKit/product';
import { pairedPrintCopy } from '../productAgent/formats/printCopy';

export interface FormatCaption {
  hook: string;
  caption: string; // hook + value + CTA (no hashtags, no link: composeCaption adds those)
  hashtags: string[];
}

export type CaptionFormat = 'CAROUSEL' | 'REEL' | 'STORY';

export const stripEmoji = (s: string) =>
  s
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

const tag = (h: string) => h.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');

const schema = z.object({
  hook: z.string().min(8).max(120),
  value: z.string().min(10).max(300),
  cta: z.string().min(5).max(160),
  hashtags: z.array(z.string().min(2).max(40)).min(5).max(12),
});

const FALLBACK_TAGS: Record<Locale, string[]> = {
  ka: ['CDCStudio', 'დიზაინი', 'ინტერიერი', 'კედლისდეკორი', 'ციფრულიპრინტი', 'სახლისდეკორი'],
  en: ['CDCStudio', 'WallArt', 'DigitalDownload', 'PrintableArt', 'HomeDecor', 'InteriorDesign'],
};

export function fallbackCaption(product: { title: string; titleEn?: string | null }, format: CaptionFormat, locale: Locale): FormatCaption {
  const ka = locale === 'ka';
  const title = cleanTitle(ka ? product.title : product.titleEn || product.title);
  const hooks: Record<CaptionFormat, [string, string]> = {
    CAROUSEL: [`გადაფურცლეთ: ${title}`, `Swipe through: ${title}`],
    REEL: [`12 წამი, ერთი ახალი იდეა თქვენი კედლისთვის`, `12 seconds, one new idea for your wall`],
    STORY: [`ახალი: ${title}`, `New: ${title}`],
  };
  const hook = pairedPrintCopy(hooks[format][ka ? 0 : 1], 120, locale);
  const value = ka ? 'ციფრული ფაილი, მყისიერი ჩამოტვირთვა, ყველა პოპულარული ზომა.' : 'Digital file, instant download, every popular print size.';
  const cta = ka ? 'დეტალები და შეძენა — ბმულზე.' : 'Details and download at the link.';
  return { hook, caption: `${hook}\n\n${value}\n${cta}`, hashtags: FALLBACK_TAGS[locale] };
}

export async function writeFormatCaption(
  cost: RunCost,
  product: { title: string; titleEn?: string | null; description: string; descriptionEn?: string | null; category: string },
  format: CaptionFormat,
  locale: Locale,
  brandNotes = ''
): Promise<FormatCaption> {
  const ka = locale === 'ka';
  const where = format === 'REEL' ? 'an Instagram/Facebook Reel' : format === 'STORY' ? 'an Instagram Story (no link stickers; text CTA)' : 'an Instagram/Facebook carousel post';
  const system =
    `You write high-conversion social captions for CDC Studio digital products, for ${where}. ` +
    `Language: ${ka ? 'Georgian (natural, modern, no transliteration)' : 'English (US)'}. ` +
    'Return JSON {"hook": string, "value": string, "cta": string, "hashtags": string[]}. ' +
    'hook: the first line, max 90 characters, concrete and curiosity-driven, no clickbait, no ALL CAPS. ' +
    'value: one sentence on what the buyer gets (digital download, sizes, use). cta: one short call to action pointing to the link. ' +
    'Use physical dimensions only from the product facts. Pair inches and centimetres whenever you mention an inch size. ' +
    `hashtags: 5-12 relevant tags without "#", ${ka ? 'mix Georgian and English' : 'English'}, include CDCStudio. ` +
    'No emoji, no prices, no claims about reviews or sales, no URLs.' +
    (brandNotes ? ` Brand notes: ${brandNotes.slice(0, 400)}` : '');
  const user = `${ka ? product.title : product.titleEn || product.title}\nCategory: ${product.category}\n${(ka ? product.description : product.descriptionEn || product.description).slice(0, 700)}`;
  try {
    const r = await writeJson(cost, system, user, schema, { tier: 'mini', priority: 'background', label: `social:caption:${format.toLowerCase()}` });
    const hook = pairedPrintCopy(stripEmoji(r.hook), 120, locale);
    const hashtags = [...new Set(r.hashtags.map(tag).filter((h) => h.length >= 2))].slice(0, 12);
    if (!hook || hashtags.length < 5) return fallbackCaption(product, format, locale);
    const caption = pairedPrintCopy(`${hook}\n\n${stripEmoji(r.value)}\n${stripEmoji(r.cta)}`, 2200, locale);
    return { hook, caption, hashtags };
  } catch (err) {
    console.error('[social] caption model failed, using fallback:', err instanceof Error ? err.message : err);
    return fallbackCaption(product, format, locale);
  }
}
