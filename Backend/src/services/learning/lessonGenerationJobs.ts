/**
 * Background queue of admin lesson generation. One lesson renders at a time across all courses (ffmpeg is
 * heavy for the API server); each course keeps a status the editor polls. In memory only: a restart drops
 * the queue, and the admin starts it again (finished lessons are skipped unless overwrite is on).
 */
import { prisma } from '../../lib/prisma';
import { LessonFormat, TextFormat } from '../../schemas/lessonGenerationSchemas';
import { isAiAgentConfigured } from '../ai/aiAgentService';
import { generateAndUploadSingleLessonVideo } from './courseVideoGeneratorService';
import { ContentLanguage, generateLessonTextContent, savedFormats } from './lessonContentGenerator';

export interface GenerationItem {
  lessonId: string;
  title: string;
  formats: LessonFormat[];
  /** false = batch run: whatever the lesson already has is left alone. */
  overwrite: boolean;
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

function missingFormats(
  lesson: { bunnyVideoId: string | null; generatedContent: Parameters<typeof savedFormats>[0] },
  wanted: LessonFormat[],
  language: ContentLanguage
): LessonFormat[] {
  const saved = savedFormats(lesson.generatedContent, language);
  return wanted.filter((f) => (f === 'video' ? !lesson.bunnyVideoId : !saved.includes(f)));
}

// Checked again when the lesson's turn comes, possibly hours after queueing: an admin may have
// uploaded a recording meanwhile, and a batch must never replace it.
async function stillWanted(item: GenerationItem, language: ContentLanguage): Promise<LessonFormat[]> {
  if (item.overwrite) return item.formats;
  const lesson = await prisma.lesson.findUnique({ where: { id: item.lessonId }, select: { bunnyVideoId: true, generatedContent: true } });
  return lesson ? missingFormats(lesson, item.formats, language) : [];
}

async function runItem(item: GenerationItem, language: ContentLanguage, status: GenerationStatus): Promise<void> {
  const fail = (format: LessonFormat, err: unknown) => {
    const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    console.error(`[lessonGeneration] ${format} failed for lesson ${item.lessonId}: ${error}`);
    status.failed.push({ lessonId: item.lessonId, title: item.title, format, error });
  };

  const formats = await stillWanted(item, language);
  // Text first: it is quick, and a render failure then costs nothing already written.
  const text = formats.filter((f): f is TextFormat => f !== 'video');
  if (text.length) {
    try {
      if (!isAiAgentConfigured()) throw new Error('AI text generation is not configured on the server.');
      const { invalid } = await generateLessonTextContent(item.lessonId, text, language);
      invalid.forEach((f) => fail(f, new Error('The AI answer was incomplete. Please retry.')));
    } catch (err) {
      text.forEach((f) => fail(f, err));
    }
  }
  if (formats.includes('video')) {
    try {
      await generateAndUploadSingleLessonVideo(item.lessonId, language);
    } catch (err) {
      fail('video', err);
    }
  }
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
    formats: LessonFormat[];
    lessonFormats?: Record<string, LessonFormat[]>;
    sectionId?: string;
    overwriteExisting: boolean;
  }
): Promise<GenerationItem[]> {
  const lessons = await prisma.lesson.findMany({
    where: { section: { courseId, ...(options.sectionId ? { id: options.sectionId } : {}) } },
    orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }],
    select: { id: true, title: true, bunnyVideoId: true, generatedContent: true },
  });
  return lessons.flatMap((lesson) => {
    const wanted = options.lessonFormats?.[lesson.id] ?? options.formats;
    const formats = options.overwriteExisting ? wanted : missingFormats(lesson, wanted, options.language);
    return formats.length ? [{ lessonId: lesson.id, title: lesson.title, formats, overwrite: options.overwriteExisting }] : [];
  });
}
