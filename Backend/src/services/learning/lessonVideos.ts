/**
 * A lesson's videos per language. `Lesson.bunnyVideoId` stays the default video; generated videos are also
 * kept at generatedContent[language].videoId. A default that neither entry names (a recording uploaded by
 * hand, or a video from before this) counts as Georgian, the platform's default teaching language.
 */
import { getBunnyEmbedUrl } from '../integrations/bunnyStreamService';

export type LessonVideoLanguage = 'ka' | 'en';
const LANGUAGES: LessonVideoLanguage[] = ['ka', 'en'];

type Content = Record<string, Record<string, unknown> | undefined>;
export interface VideoFields {
  bunnyVideoId: string | null;
  generatedContent?: unknown;
}

const contentOf = (value: unknown): Content => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Content) : {});
const storedId = (content: Content, language: LessonVideoLanguage): string | null => {
  const id = content[language]?.videoId;
  return typeof id === 'string' && id ? id : null;
};

// Pulls a bare Bunny Stream video GUID out of a pasted embed/play URL
// (e.g. "https://iframe.mediadelivery.net/embed/710897/<guid>") — passes
// through unchanged if it's already just the ID.
export function extractBunnyVideoId(input: string): string {
  const match = input.match(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/);
  return match ? match[1] : input.trim();
}

export function lessonVideoIds(lesson: VideoFields): Partial<Record<LessonVideoLanguage, string>> {
  const content = contentOf(lesson.generatedContent);
  const ids: Partial<Record<LessonVideoLanguage, string>> = {};
  for (const language of LANGUAGES) {
    const id = storedId(content, language);
    if (id) ids[language] = id;
  }
  const { bunnyVideoId } = lesson;
  if (bunnyVideoId && !ids.ka && ids.en !== bunnyVideoId) ids.ka = bunnyVideoId;
  return ids;
}

/** Embed URLs of the lesson's videos by language, for the playback responses. */
export function lessonVideoUrls(lesson: VideoFields): Partial<Record<LessonVideoLanguage, string>> {
  return Object.fromEntries(Object.entries(lessonVideoIds(lesson)).map(([language, id]) => [language, getBunnyEmbedUrl(id)]));
}

const withoutId = (content: Content, language: LessonVideoLanguage): Content => {
  if (!content[language]) return content;
  const { videoId: _removed, ...rest } = content[language]!;
  return { ...content, [language]: rest };
};

/**
 * Saves a newly generated video without touching the other language. It becomes the default only when the
 * lesson has none yet or the default was this language's video.
 */
export function withGeneratedVideo(lesson: VideoFields, language: LessonVideoLanguage, videoId: string) {
  const becomesDefault = !lesson.bunnyVideoId || lessonVideoIds(lesson)[language] === lesson.bunnyVideoId;
  const content = contentOf(lesson.generatedContent);
  // A Georgian default that no entry names is written down now: otherwise it would vanish from the toggle's
  // bookkeeping the moment another language is added.
  const georgian = lessonVideoIds(lesson).ka;
  const kept = georgian && language !== 'ka' ? { ...content, ka: { ...content.ka, videoId: georgian } } : content;
  return {
    bunnyVideoId: becomesDefault ? videoId : lesson.bunnyVideoId!,
    becomesDefault,
    generatedContent: { ...kept, [language]: { ...kept[language], videoId } },
  };
}

/**
 * An admin or instructor replaced the default video by hand (or cleared it with null). A new recording
 * takes the Georgian place and any English video stays; clearing removes every language.
 * `replaced` lists the Bunny videos nothing points to afterwards.
 */
export function withReplacedDefault(lesson: VideoFields, videoId: string | null) {
  const content = contentOf(lesson.generatedContent);
  const before = [lesson.bunnyVideoId, storedId(content, 'ka'), storedId(content, 'en')];
  let next = withoutId(content, 'ka');
  if (videoId === null || storedId(next, 'en') === videoId) next = withoutId(next, 'en');
  const stillUsed = [videoId, storedId(next, 'en')];
  return {
    generatedContent: next,
    replaced: Array.from(new Set(before.filter((id): id is string => Boolean(id) && !stillUsed.includes(id)))),
  };
}

export const allLessonVideoIds = (lesson: VideoFields): string[] =>
  Array.from(new Set([lesson.bunnyVideoId, ...Object.values(lessonVideoIds(lesson))].filter((id): id is string => Boolean(id))));
