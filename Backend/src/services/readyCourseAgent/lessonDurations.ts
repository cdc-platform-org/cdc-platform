/**
 * Lesson lengths of an agent-built course, from the AI teacher's lesson blueprints (the rules live in learning/lessonDuration.ts).
 * Exports: BlueprintLesson, blueprintSeconds, moduleLessonSeconds, recomputeLegacyDurations, RecomputeResult.
 *
 * build.ts gives every catalog lesson its first length, update.ts re-estimates a re-planned lesson, and the admin "recompute" button
 * (routes/admin/adminReadyCourses.ts) fixes lessons of older courses that still show the old fixed 35:00.
 */
import { prisma } from '../../lib/prisma';
import { DurationInput, LEGACY_FIXED_LESSON_SECONDS, courseVideoLanguage, estimateLessonSeconds, finalProjectFlags } from '../learning/lessonDuration';
import { interactiveVideoSeconds } from '../videoTutorials/lessonInteractive';
import { ReadyCourseError } from './types';

/** The MentorLesson fields an estimate reads; `plan` is the stored blueprint JSON (courseMentorAgent/types.ts lessonBlueprintSchema). */
export interface BlueprintLesson { kind: string; objectives: string[]; topics: string[]; plan: unknown }

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const objects = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);

// Stored plans are model output saved as JSON: every field is read defensively.
function durationInput(lesson: BlueprintLesson, isFinalProject: boolean): DurationInput {
  const plan = (lesson.plan && typeof lesson.plan === 'object' ? lesson.plan : {}) as Record<string, unknown>;
  const homework = plan.homework && typeof plan.homework === 'object' ? (plan.homework as Record<string, unknown>) : {};
  return {
    kind: lesson.kind,
    isFinalProject,
    flow: objects(plan.flow).map((s) => ({ minutes: typeof s.minutes === 'number' ? s.minutes : null })),
    objectives: lesson.objectives,
    topics: lesson.topics,
    practiceIdeas: objects(plan.practiceIdeas).map((p) => ({ description: text(p.description) })),
    texts: [text(plan.summary), text(plan.realWorldExample), text(homework.description)],
  };
}

export const blueprintSeconds = (lesson: BlueprintLesson, isFinalProject = false): number => estimateLessonSeconds(durationInput(lesson, isFinalProject));

/** One length per lesson, module by module (the course's final project is found across all modules). */
export function moduleLessonSeconds(modules: readonly { lessons: readonly BlueprintLesson[] }[]): number[][] {
  const final = finalProjectFlags(modules);
  return modules.map((m, mi) => m.lessons.map((l, li) => blueprintSeconds(l, final[mi][li])));
}

export interface RecomputeResult {
  /** Lessons still at the old fixed length. */
  candidates: number;
  changes: { lessonId: string; title: string; fromSeconds: number; toSeconds: number; source: 'VIDEO' | 'ESTIMATE' }[];
  /** Candidates with neither a video nor a linked AI-teacher lesson to estimate from. */
  skipped: number;
  applied: boolean;
}

/**
 * Lessons of an agent-built course that still show exactly 35:00 get a real length: the AI video's length in the course's language when
 * one exists, otherwise the estimate from the lesson's blueprint. Any other value (hand-set, a real video, a new estimate) is left alone,
 * so running it twice changes nothing. `dryRun` only reports.
 */
export async function recomputeLegacyDurations(courseId: string, { dryRun }: { dryRun: boolean }): Promise<RecomputeResult> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { language: true, teachingLanguages: true, agentConfig: { select: { mentorCourseId: true } } },
  });
  if (!course) throw new ReadyCourseError(404, 'Course not found.');
  const mentorCourseId = course.agentConfig?.mentorCourseId;
  if (!mentorCourseId) throw new ReadyCourseError(409, 'Only a course built by the course agent has lesson plans to recompute from.', 'NOT_AGENT_BUILT');

  const [stuck, modules] = await Promise.all([
    prisma.lesson.findMany({
      where: { section: { courseId }, durationSeconds: LEGACY_FIXED_LESSON_SECONDS },
      orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }],
      select: { id: true, title: true, durationSeconds: true, generatedContent: true },
    }),
    prisma.mentorModule.findMany({
      where: { courseId: mentorCourseId },
      orderBy: { position: 'asc' },
      include: { lessons: { orderBy: { position: 'asc' }, select: { kind: true, objectives: true, topics: true, plan: true, catalogLessonId: true } } },
    }),
  ]);

  const estimates = moduleLessonSeconds(modules);
  const byCatalogId = new Map<string, number>();
  modules.forEach((m, mi) => m.lessons.forEach((l, li) => { if (l.catalogLessonId) byCatalogId.set(l.catalogLessonId, estimates[mi][li]); }));
  const videoLanguage = courseVideoLanguage(course);

  const changes: RecomputeResult['changes'] = [];
  for (const lesson of stuck) {
    const video = interactiveVideoSeconds(lesson, videoLanguage);
    const estimate = byCatalogId.get(lesson.id);
    const toSeconds = video ? Math.round(video) : estimate;
    if (!toSeconds) continue;
    changes.push({ lessonId: lesson.id, title: lesson.title, fromSeconds: lesson.durationSeconds, toSeconds, source: video ? 'VIDEO' : 'ESTIMATE' });
  }
  if (!dryRun && changes.length) {
    // Re-checked per row: a length edited by hand after the preview is never overwritten.
    await prisma.$transaction(changes.map((c) => prisma.lesson.updateMany({ where: { id: c.lessonId, durationSeconds: LEGACY_FIXED_LESSON_SECONDS }, data: { durationSeconds: c.toSeconds } })));
  }
  return { candidates: stuck.length, changes, skipped: stuck.length - changes.length, applied: !dryRun };
}
