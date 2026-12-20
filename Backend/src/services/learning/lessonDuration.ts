/**
 * How long a catalog lesson is shown to take in the course player (Lesson.durationSeconds, "mm:ss" in /courses/[id]/learn).
 * Exports: LESSON_MINUTES_BY_KIND, FINAL_PROJECT_MINUTES, PLANNER_LESSON_LENGTH, LEGACY_FIXED_LESSON_SECONDS, MAX_LESSON_MINUTES,
 * minuteRange, estimateLessonMinutes, estimateLessonSeconds, finalProjectFlags, courseVideoLanguage, videoDurationPatch.
 *
 * Until 2026-12-20 the ready-made course agent wrote the same 35 minutes into every lesson. Now:
 *  - each lesson kind has a range (a summary or quiz is shorter than a main lesson, practice and projects take longest), and the
 *    content volume of the lesson's blueprint picks the minute inside it, so two lessons of one kind still differ;
 *  - a real rendered video replaces the estimate (videoDurationPatch, used by videoTutorials/lessonInteractive.ts; the slide-video
 *    generator in courseVideoGeneratorService.ts already writes its real length);
 *  - an admin can set the length by hand in the course editor (schemas/courseSchemas.ts caps it at MAX_LESSON_MINUTES).
 * The model only suggests a "flow" (steps with minutes); this file decides the number.
 * Not to be confused with learning/lessonBlueprint.ts MIN_LESSON_MINUTES: that is the drafting rule of an AI video lesson, not a display length.
 */

export interface MinuteRange { min: number; max: number }

type LessonKind = 'LEARN' | 'PRACTICE' | 'REVIEW' | 'PROJECT' | 'ASSESSMENT';

/** Minutes per lesson kind (the AI teacher's MentorLessonKind): intro / summary / quiz 10-15, main lesson 15-20, practice / project 20-25. */
export const LESSON_MINUTES_BY_KIND: Readonly<Record<LessonKind, MinuteRange>> = {
  REVIEW: { min: 10, max: 15 },
  ASSESSMENT: { min: 10, max: 15 },
  LEARN: { min: 15, max: 20 },
  PRACTICE: { min: 20, max: 25 },
  PROJECT: { min: 20, max: 25 },
};
/** Only the course's final project (the last PROJECT of the last module) may take up to 30 minutes. */
export const FINAL_PROJECT_MINUTES: MinuteRange = { min: 20, max: 30 };
/** What the planner prompt is told for a ready-made course (courseMentorAgent/prompts/plannerPrompts.ts). */
export const PLANNER_LESSON_LENGTH = { byKind: LESSON_MINUTES_BY_KIND, finalProjectMax: FINAL_PROJECT_MINUTES.max };
/** The one length every agent-built lesson got before this file: lessons still at it are recomputed (readyCourseAgent/lessonDurations.ts). */
export const LEGACY_FIXED_LESSON_SECONDS = 35 * 60;
/** Upper bound of a hand-set length (admin / instructor course editors). */
export const MAX_LESSON_MINUTES = 300;

export interface DurationInput {
  kind?: string | null;
  isFinalProject?: boolean;
  /** The model's suggested steps; used only when their total fits the kind's range. */
  flow?: { minutes?: number | null }[] | null;
  objectives?: string[] | null;
  topics?: string[] | null;
  practiceIdeas?: { description?: string | null }[] | null;
  /** Other lesson text: summary, real-world example, homework. */
  texts?: (string | null | undefined)[] | null;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function minuteRange(kind: string | null | undefined, isFinalProject = false): MinuteRange {
  if (kind === 'PROJECT' && isFinalProject) return FINAL_PROJECT_MINUTES;
  return LESSON_MINUTES_BY_KIND[(kind ?? '') as LessonKind] ?? LESSON_MINUTES_BY_KIND.LEARN;
}

/**
 * 0 = a thin lesson, 1 = a full one. Items: objectives + topics + practice tasks (a task counts double: it is done, not read).
 * Text: summary, example, homework and task descriptions. The bounds are what the planner's blueprints usually span
 * (about 4-20 items, 300-3000 characters).
 */
function contentVolume(input: DurationInput): number {
  const practice = input.practiceIdeas ?? [];
  const items = (input.objectives?.length ?? 0) + (input.topics?.length ?? 0) + 2 * practice.length;
  const chars = [...(input.texts ?? []), ...practice.map((p) => p.description)].reduce((n, t) => n + (typeof t === 'string' ? t.length : 0), 0);
  return 0.6 * clamp01((items - 4) / 16) + 0.4 * clamp01((chars - 300) / 2700);
}

export function estimateLessonMinutes(input: DurationInput): number {
  const range = minuteRange(input.kind, input.isFinalProject);
  const fromContent = range.min + contentVolume(input) * (range.max - range.min);
  const flowTotal = (input.flow ?? []).reduce((n, step) => n + (Number.isFinite(step?.minutes) ? Number(step.minutes) : 0), 0);
  // A flow outside the range (e.g. the old prompt's 35 minutes) says nothing about this lesson: it is ignored, not clamped.
  const minutes = flowTotal >= range.min && flowTotal <= range.max ? (fromContent + flowTotal) / 2 : fromContent;
  return Math.min(range.max, Math.max(range.min, Math.round(minutes)));
}

export const estimateLessonSeconds = (input: DurationInput): number => estimateLessonMinutes(input) * 60;

/** Which lesson is the course's final project: the last PROJECT of the last module (none when that module has no project). */
export function finalProjectFlags(modules: readonly { lessons: readonly { kind?: string | null }[] }[]): boolean[][] {
  const flags = modules.map((m) => m.lessons.map(() => false));
  const last = modules.length - 1;
  if (last < 0) return flags;
  const index = modules[last].lessons.map((l) => l.kind).lastIndexOf('PROJECT');
  if (index >= 0) flags[last][index] = true;
  return flags;
}

/** The language whose video sets a lesson's length: the course's first teaching language, else its older language field. */
export function courseVideoLanguage(course: { language?: string | null; teachingLanguages?: readonly string[] | null }): string {
  return course.teachingLanguages?.[0] ?? (course.language === 'ENGLISH' ? 'en' : 'ka');
}

/**
 * After an AI video render: the lesson's length becomes the real video length when it is a new main video (not another voice of
 * the same lesson) in the course's own language. Videos in other languages keep the lesson's one number unchanged.
 */
export function videoDurationPatch(
  video: { addVoice: boolean; language: string; seconds: number },
  course: { language?: string | null; teachingLanguages?: readonly string[] | null }
): { durationSeconds?: number } {
  if (video.addVoice || !(video.seconds > 0) || video.language !== courseVideoLanguage(course)) return {};
  return { durationSeconds: Math.round(video.seconds) };
}
