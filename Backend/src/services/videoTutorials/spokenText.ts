/**
 * Rules for narration that a voice must read: in Georgian every number is spelled out (the numeral agrees in case with its noun, which only
 * the model writing the sentence can get right) and English terms are written phonetically in Georgian letters, because the Georgian voice
 * reads digits and Latin words unpredictably. The slide text keeps the real spelling. Used by lessonDraft.ts to send a block back once
 * a rule is broken; the SSML clean-up for everything else is in ai/speechSsml.ts.
 */
import type { TutorialLanguage } from './plan';

/** Rules text for the prompt, per language ('' when the voice needs none). */
export const spokenRules = (language: TutorialLanguage): string =>
  language === 'ka'
    ? 'Narration is only read aloud: write every number in Georgian words with the correct case (never digits), and write English terms and code words phonetically in Georgian letters (for example ჯავასკრიპტი, ლეთ, კონსტ). Slide titles and bullets keep the real spelling and digits.'
    : '';

/** The first broken rule of a narration line, as a sentence for the retry, or null. */
export function spokenTextIssue(text: string, language: TutorialLanguage): string | null {
  if (language !== 'ka') return null;
  if (/\d/.test(text)) return 'a narration contains digits; write every number in words';
  if (/[A-Za-z]{2,}/.test(text)) return 'a narration contains Latin words; write English terms phonetically in Georgian letters';
  return null;
}
