/**
 * Output language for every Educator Hub generation (the 9 site locales).
 * The models drift into English when most of a prompt is English (seen in QA:
 * Georgian grading feedback and lesson-plan headings came back in English), so
 * every prompt ends with languageDirective(), which pins headings, labels and
 * all prose to the chosen language.
 */
import { z } from 'zod';

export const EDUCATOR_LANGUAGES = ['ka', 'en', 'az', 'de', 'es', 'fr', 'hy', 'tr', 'uk'] as const;
export type EducatorLanguage = (typeof EDUCATOR_LANGUAGES)[number];
export const educatorLanguageSchema = z.enum(EDUCATOR_LANGUAGES);

export const ESSAY_LANGUAGE_NAME: Record<EducatorLanguage, string> = {
  ka: 'Georgian', en: 'English', az: 'Azerbaijani', de: 'German', es: 'Spanish', fr: 'French', hy: 'Armenian', tr: 'Turkish', uk: 'Ukrainian',
};

export function languageDirective(language: EducatorLanguage): string {
  const name = ESSAY_LANGUAGE_NAME[language];
  return `LANGUAGE: write EVERYTHING in ${name} — every heading, table header, label, list item and sentence, including the values inside the JSON. Do not use English words for headings or labels${language === 'en' ? '' : ` (for example no "Learning Outcomes", "Score", "Feedback" — translate them into ${name})`}. JSON keys stay exactly as specified.`;
}
