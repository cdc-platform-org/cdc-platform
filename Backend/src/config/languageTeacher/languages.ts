/**
 * Aia language teacher — language registry. THE place that decides which
 * languages exist: adding a new target language (e.g. Spanish, Japanese) is
 * adding one entry to TARGET_LANGUAGES below — no route, schema, migration or
 * frontend change (the UI reads this list from GET /api/language-teacher/config
 * and names languages with Intl.DisplayNames).
 *
 * Not here: daily limits (limits.ts), USD prices (pricing.ts), prompt text that
 * is not language-specific (services/languageTeacher/prompts.ts).
 */
import { AZURE_SPEECH_VOICE, AZURE_SPEECH_VOICE_EN } from '../../utils/env';

export type SkillId = 'speaking' | 'listening' | 'reading' | 'writing';
export const SKILLS: readonly SkillId[] = ['speaking', 'listening', 'reading', 'writing'];

export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

/** A language the learner can be explained things in (the site's 9 UI languages). */
export interface SourceLanguage {
  code: string;
  /** English name — used inside prompts ("explain in Georgian"). */
  englishName: string;
  /** Azure Neural voice used when Aia speaks a short explanation in this language. */
  azureVoice: string;
}

/** A language the learner practises. */
export interface TargetLanguage {
  code: string;
  englishName: string;
  azureVoice: string;
  /** Speed multiplier for the "slow" listening tempo (1 = normal). */
  slowSpeed: number;
  /** True when the script is not Latin/Cyrillic-readable for our learners (zh): content carries a romanization line. */
  needsRomanization: boolean;
  /** Language-specific teaching emphasis, appended to every skill prompt. */
  pedagogy: string;
  /** One short phrase of that emphasis — what Aia says about herself in the demo. */
  focus: string;
}

// en/ka voices honour the existing env overrides so the avatar sounds exactly
// as before for those two languages.
const VOICE = {
  ka: AZURE_SPEECH_VOICE,
  en: AZURE_SPEECH_VOICE_EN,
  de: 'de-DE-KatjaNeural',
  es: 'es-ES-ElviraNeural',
  fr: 'fr-FR-DeniseNeural',
  uk: 'uk-UA-PolinaNeural',
  tr: 'tr-TR-EmelNeural',
  hy: 'hy-AM-AnahitNeural',
  az: 'az-AZ-BanuNeural',
  zh: 'zh-CN-XiaoxiaoNeural',
} as const;

export const SOURCE_LANGUAGES: readonly SourceLanguage[] = [
  { code: 'ka', englishName: 'Georgian', azureVoice: VOICE.ka },
  { code: 'en', englishName: 'English', azureVoice: VOICE.en },
  { code: 'de', englishName: 'German', azureVoice: VOICE.de },
  { code: 'es', englishName: 'Spanish', azureVoice: VOICE.es },
  { code: 'fr', englishName: 'French', azureVoice: VOICE.fr },
  { code: 'uk', englishName: 'Ukrainian', azureVoice: VOICE.uk },
  { code: 'tr', englishName: 'Turkish', azureVoice: VOICE.tr },
  { code: 'hy', englishName: 'Armenian', azureVoice: VOICE.hy },
  { code: 'az', englishName: 'Azerbaijani', azureVoice: VOICE.az },
];

export const TARGET_LANGUAGES: readonly TargetLanguage[] = [
  {
    code: 'en',
    englishName: 'English',
    azureVoice: VOICE.en,
    slowSpeed: 0.75,
    needsRomanization: false,
    pedagogy:
      'Teach natural, idiomatic English: common idioms, collocations and phrasal verbs, natural word order and register (casual vs polite). Prefer what a native speaker would actually say over textbook phrasing, and point out literal-translation habits that sound unnatural.',
    focus: 'natural idioms and word order',
  },
  {
    code: 'de',
    englishName: 'German',
    azureVoice: VOICE.de,
    slowSpeed: 0.75,
    needsRomanization: false,
    pedagogy:
      'Focus on German grammar that learners trip over: the article and gender of every noun (der/die/das, always shown with the noun), the four cases (Nominativ, Akkusativ, Dativ, Genitiv) and which prepositions/verbs trigger them, verb-second and verb-final word order, separable verbs, and noun capitalisation.',
    focus: 'articles and cases',
  },
  {
    code: 'zh',
    englishName: 'Mandarin Chinese (Simplified)',
    azureVoice: VOICE.zh,
    slowSpeed: 0.7,
    needsRomanization: true,
    pedagogy:
      'Use Simplified Chinese. EVERY Chinese sentence must be accompanied by pinyin with tone marks. Explain the four tones and tone changes (e.g. third-tone sandhi), point out how characters are built (radicals/components) for new words, and mention measure words and the fact that there is no verb conjugation. Keep new characters few per exercise.',
    focus: 'tones, pinyin and characters',
  },
  {
    code: 'tr',
    englishName: 'Turkish',
    azureVoice: VOICE.tr,
    slowSpeed: 0.75,
    needsRomanization: false,
    pedagogy:
      'Focus on Turkish agglutination: show how suffixes are chained onto a root (break the word into root + suffixes), explain vowel harmony (two-way and four-way) and why the suffix vowel changes, and the subject-object-verb word order. Keep suffix chains short at low levels.',
    focus: 'agglutination and vowel harmony',
  },
  {
    code: 'fr',
    englishName: 'French',
    azureVoice: VOICE.fr,
    slowSpeed: 0.75,
    needsRomanization: false,
    pedagogy:
      'Focus on French pronunciation and rhythm: silent letters, liaison and enchaînement, nasal vowels, the French r, and contractions/elision (l’, j’, du/des, au/aux). Mention noun gender and agreement briefly where it affects the sentence.',
    focus: 'pronunciation and contractions',
  },
];

const TARGET_BY_CODE = new Map(TARGET_LANGUAGES.map((l) => [l.code, l]));
const SOURCE_BY_CODE = new Map(SOURCE_LANGUAGES.map((l) => [l.code, l]));

export const SOURCE_LANGUAGE_CODES = SOURCE_LANGUAGES.map((l) => l.code);
export const TARGET_LANGUAGE_CODES = TARGET_LANGUAGES.map((l) => l.code);
/** Every language Aia can speak: all targets plus all explanation languages. */
export const SPEECH_LANGUAGE_CODES = Array.from(new Set([...SOURCE_LANGUAGE_CODES, ...TARGET_LANGUAGE_CODES]));

export const getTargetLanguage = (code: string): TargetLanguage | undefined => TARGET_BY_CODE.get(code);
export const getSourceLanguage = (code: string): SourceLanguage | undefined => SOURCE_BY_CODE.get(code);

/** Azure voice for any speakable language code (targets win over source entries). */
export function getSpeechVoice(code: string): string | undefined {
  return TARGET_BY_CODE.get(code)?.azureVoice ?? SOURCE_BY_CODE.get(code)?.azureVoice;
}

/** "de-DE-KatjaNeural" -> "de-DE" (the same derivation the book narration uses). */
export function voiceLocale(voiceShortName: string): string {
  return voiceShortName.split('-').slice(0, 2).join('-');
}
