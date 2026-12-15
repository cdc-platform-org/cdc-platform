/**
 * Trainer material - the exact wording a trainer confirms, versioned. The browser shows THIS text, so the hash stored
 * with a consent always matches what was on screen. Change the wording = bump the version.
 * Exports: MATERIAL_TERMS_VERSION, SHARE_PURPOSE, ConsentLocale, consentLocale, materialWording, wordingHash.
 *
 * Legal wording exists in ka and en only (other site languages are shown the English text) until it is reviewed.
 */
import { createHash } from 'crypto';

export const MATERIAL_TERMS_VERSION = '2026-12-10';
export const SHARE_PURPOSE = 'SHARED_KNOWLEDGE';

export type ConsentLocale = 'ka' | 'en';

const WORDING: Record<ConsentLocale, { notice: string; rights: string; share: string }> = {
  ka: {
    notice:
      'ატვირთულ მასალაზე საავტორო უფლება რჩება თქვენ. CDC მას ამუშავებს მხოლოდ ამ კურსის სწავლებისთვის, მათ შორის AI სერვისის მომწოდებლების მეშვეობით. მასალის წაშლა ნებისმიერ დროს შეგიძლიათ.',
    rights: 'ვადასტურებ, რომ მაქვს ამ მასალის გამოყენების უფლება.',
    share:
      'ვთანხმდები, რომ ამ მასალის ცოდნა, CDC-ის შემოწმების შემდეგ, გამოიყენონ სხვა კურსების AI ასისტენტებმაც. მასალა საჯაროდ არ გამოქვეყნდება. თანხმობის გაუქმება ნებისმიერ დროს შემიძლია.',
  },
  en: {
    notice:
      'You keep the copyright in everything you upload. CDC processes it only to teach this course, including through AI service providers. You can delete your material at any time.',
    rights: 'I confirm that I have the right to use this material.',
    share:
      'I agree that, after a CDC review, the AI assistants of other courses may also use the knowledge in this material. It is never published. I can withdraw this consent at any time.',
  },
};

export const consentLocale = (raw: unknown): ConsentLocale => (typeof raw === 'string' && raw.toLowerCase().startsWith('ka') ? 'ka' : 'en');

export function materialWording(locale: ConsentLocale) {
  return { version: MATERIAL_TERMS_VERSION, locale, ...WORDING[locale] };
}

export function wordingHash(locale: ConsentLocale): string {
  const { notice, share } = WORDING[locale];
  return createHash('sha256').update(`${MATERIAL_TERMS_VERSION}\n${notice}\n${share}`).digest('hex');
}
