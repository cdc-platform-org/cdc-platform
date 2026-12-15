/**
 * Background queue of admin lesson generation. One lesson renders at a time across all courses (ffmpeg is
 * heavy for the API server); each course keeps a status the editor polls. In memory only: a restart drops
 * the queue, and the admin starts it again (finished lessons are skipped unless overwrite is on).
 */
import { prisma } from '../../lib/prisma';
import { LessonFormat, PRACTICAL_TYPES, PracticalType, TextFormat } from '../../schemas/lessonGenerationSchemas';
import { inferAssignmentTypes } from './lessonAssessment';
import { lessonVideoIds } from './lessonVideos';
import { recordDefaultLanguage } from './lessonVideoStore';
import { isAiAgentConfigured } from '../ai/aiAgentService';
import { generateAndUploadSingleLessonVideo } from './courseVideoGeneratorService';
import { ContentLanguage, generateLessonTextContent, savedAssignmentTypes, savedFormats } from './lessonContentGenerator';

export interface GenerationItem {
  lessonId: string;
  title: string;
  formats: LessonFormat[];
  /** false = batch run: whatever the lesson already has is left alone. */
  overwrite: boolean;
  // For `practice`; omitted = matched from the syllabus line.
  assignmentTypes?: PracticalType[];
}

export interface GenerationStatus {
  running: boolean;
  total: number;
  done: number;
  failed: { lessonId: string; title: string; format: LessonFormat; error: string }[];
}

const statuses = new Map<string, GenerationStatus>();
let queue: Promise<void> = Promise.resolve();

export function getGenerationStatus(courseId: string): GenerationStatus {
  return statuses.get(courseId) ?? { running: false, total: 0, done: 0, failed: [] };
}

/** What the lesson still lacks: whole formats, and for `practice` the assignment types not written yet. */
function missingWork(
  lesson: { bunnyVideoId: string | null; generatedContent: Parameters<typeof savedFormats>[0] },
  wanted: LessonFormat[],
  types: PracticalType[],
  language: ContentLanguage
): { formats: LessonFormat[]; assignmentTypes: PracticalType[] } {
  const saved = savedFormats(lesson.generatedContent, language);
  const have = savedAssignmentTypes(lesson.generatedContent, language);
  const assignmentTypes = types.filter((t) => !have.includes(t));
  const formats = wanted.filter((f) => {
    // Per language: an English run adds a video beside an existing Georgian one.
    if (f === 'video') return !lessonVideoIds(lesson)[language];
    return f === 'practice' ? assignmentTypes.length > 0 : !saved.includes(f);
  });
  return { formats, assignmentTypes };
}

// Checked again when the lesson's turn comes, possibly hours after queueing: an admin may have
// uploaded a recording meanwhile, and a batch must never replace it.
async function stillWanted(item: GenerationItem, language: ContentLanguage) {
  if (item.overwrite) return item;
  const lesson = await prisma.lesson.findUnique({ where: { id: item.lessonId }, select: { bunnyVideoId: true, generatedContent: true } });
  return lesson ? missingWork(lesson, item.formats, item.assignmentTypes ?? [], language) : { formats: [], assignmentTypes: [] };
}

async function runItem(item: GenerationItem, language: ContentLanguage, status: GenerationStatus): Promise<void> {
  const fail = (format: LessonFormat, err: unknown) => {
    const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    console.error(`[lessonGeneration] ${format} failed for lesson ${item.lessonId}: ${error}`);
    status.failed.push({ lessonId: item.lessonId, title: item.title, format, error });
  };

  const { formats, assignmentTypes } = await stillWanted(item, language);
  // Text first: it is quick, and a render failure then costs nothing already written.
  const media = formats.filter((f): f is TextFormat => f === 'slides' || f === 'audioDrill');
  const assessment = formats.filter((f): f is TextFormat => f === 'quiz' || f === 'practice');
  // Two AI calls: one answer holding everything is long enough to time out, losing all of it.
  for (const text of [media, assessment]) {
    if (!text.length) continue;
    try {
      if (!isAiAgentConfigured()) throw new Error('AI text generation is not configured on the server.');
      const { invalid } = await generateLessonTextContent(item.lessonId, text, language, assignmentTypes);
      invalid.forEach((f) => fail(f, new Error('The AI answer was incomplete. Please retry.')));
    } catch (err) {
      text.forEach((f) => fail(f, err));
    }
  }
  if (formats.includes('video')) {
    try {
      await generateAndUploadSingleLessonVideo(item.lessonId, language, { keepExisting: !item.overwrite });
    } catch (err) {
      fail('video', err);
    }
  }
}

type RequestedType = PracticalType | 'quiz';

/** Splits a request into formats and practical types: the assignment type 'quiz' is the `quiz` format. */
export function resolveRequest(formats: LessonFormat[] | undefined, types?: RequestedType[]) {
  const practical = PRACTICAL_TYPES.filter((t) => types?.includes(t));
  const wanted = new Set<LessonFormat>(formats ?? (types?.length ? [] : ['video']));
  if (types?.includes('quiz')) wanted.add('quiz');
  if (practical.length) wanted.add('practice');
  return { formats: Array.from(wanted), assignmentTypes: practical.length ? practical : undefined };
}

export function startGeneration(
  courseId: string,
  items: GenerationItem[],
  language: ContentLanguage
): { queuedLessons: number; alreadyRunning: boolean } {
  if (statuses.get(courseId)?.running) return { queuedLessons: 0, alreadyRunning: true };
  if (!items.length) return { queuedLessons: 0, alreadyRunning: false };

  const status: GenerationStatus = { running: true, total: items.length, done: 0, failed: [] };
  statuses.set(courseId, status);
  queue = queue.then(async () => {
    for (const item of items) {
      // One lesson's database error must not end the queue for every later job.
      await runItem(item, language, status).catch((err) => console.error(`[lessonGeneration] lesson ${item.lessonId}:`, err));
      status.done += 1;
    }
    status.running = false;
  });
  return { queuedLessons: items.length, alreadyRunning: false };
}

/** Lessons of a course (or one section) that still need something, with the formats each one needs. */
export async function planCourseGeneration(
  courseId: string,
  options: {
    language: ContentLanguage;
    formats?: LessonFormat[];
    lessonFormats?: Record<string, LessonFormat[]>;
    assignmentTypes?: RequestedType[];
    lessonAssignmentTypes?: Record<string, RequestedType[]>;
    sectionId?: string;
    overwriteExisting: boolean;
  }
): Promise<GenerationItem[]> {
  const where = { section: { courseId, ...(options.sectionId ? { id: options.sectionId } : {}) } };
  // Older videos have no language recorded; without it a Georgian run would skip a lesson that only has English.
  const defaults = await prisma.lesson.findMany({ where: { ...where, bunnyVideoId: { not: null } }, select: { id: true } });
  for (const { id } of defaults) await recordDefaultLanguage(id);
  const lessons = await prisma.lesson.findMany({
    where,
    orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }],
    select: { id: true, title: true, titleEn: true, assignmentPrompt: true, bunnyVideoId: true, generatedContent: true },
  });
  return lessons.flatMap((lesson) => {
    const request = resolveRequest(
      options.lessonFormats?.[lesson.id] ?? options.formats,
      options.lessonAssignmentTypes?.[lesson.id] ?? options.assignmentTypes
    );
    // Automatic types never add to a lesson that already has assignments: the admin may have left them out.
    const automatic = !options.overwriteExisting && savedAssignmentTypes(lesson.generatedContent, options.language).length;
    const types = request.assignmentTypes ?? (automatic ? [] : inferAssignmentTypes(lesson));
    const wanted = options.overwriteExisting
      ? { formats: request.formats, assignmentTypes: types }
      : missingWork(lesson, request.formats, types, options.language);
    if (!wanted.formats.length) return [];
    return [{ lessonId: lesson.id, title: lesson.title, ...wanted, overwrite: options.overwriteExisting }];
  });
}
