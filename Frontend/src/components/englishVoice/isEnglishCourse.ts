/**
 * Does this course / lesson teach English? Mirror of Backend services/englishVoice/scenario.ts (isEnglishCourse): the voice button is
 * shown only for English courses; the server decides for real (409 NOT_ENGLISH).
 */
const ENGLISH = /\benglish\b|ინგლისურ|английск|англійськ|\bingilis|anglais|inglés|\bingles\b|englisch|ingilizce|İngilizce|անգլերեն/i;

export function isEnglishCourse(texts: Array<string | null | undefined>): boolean {
  return texts.some((t) => !!t && ENGLISH.test(t));
}
