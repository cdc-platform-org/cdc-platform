/**
 * Ready-made course agent - builds a whole catalog course from VERIFIED knowledge-hub documents.
 * Exports: createReadyCourse, startReadyCourseBuild, runReadyCourseBuild, materializeCourse, BUILD_INSTRUCTIONS.
 *
 * Flow (all AI work reuses the AI-teacher planner in services/courseMentorAgent, nothing is planned twice):
 *  1. createReadyCourse: the catalog Course (DRAFT, AI_AGENT_COURSE, price, billing type), an AI-teacher structure
 *     (MentorCourse, self-paced: one lesson per calendar day, every date already past) and the agent config that records
 *     what the admin picked. Then the build runs in the background; the admin page polls GET /api/admin/ready-courses.
 *  2. runReadyCourseBuild: every verified document becomes a source of the AI teacher (documentIngestion.processDocument:
 *     chunks + embeddings), then curriculumPlanner.runCoursePlanning plans modules and lessons from those sources ONLY.
 *  3. materializeCourse: catalog sections and lessons mirror the plan (each AI lesson linked to its catalog lesson, which is
 *     what the certificate gate counts), each lesson gets its own length from its kind and content (lessonDurations.ts; never
 *     one fixed number for all), lessons get platform workspace links (studioLinks.ts), the course gets the
 *     platform's AI exam (Exam row: AI questions, Focus Guard proctoring of an AI_AGENT_COURSE, QR certificate on a pass),
 *     and knowledge version 1 records the modules, so a later update can be reviewed Before / After.
 * The course stays DRAFT: publish.ts puts it on sale with one admin click.
 */
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { processDocument } from '../courseMentorAgent/documentIngestion';
import { runCoursePlanning } from '../courseMentorAgent/curriculumPlanner';
import { listHubEntries } from '../knowledgeBase';
import type { CreateReadyCourseInput } from '../../schemas/readyCourseSchemas';
import { MAX_QUESTIONS, MIN_EXAMPLES } from '../learning/lessonBlueprint';
import { LESSON_MINUTES_BY_KIND, PLANNER_LESSON_LENGTH } from '../learning/lessonDuration';
import { moduleLessonSeconds } from './lessonDurations';
import { localizeCatalog } from './localize';
import { loadVerifiedDocuments, VerifiedDocument } from './ragSources';
import { matchStudioLinks, StudioTool } from './studioLinks';
import { BUILD_STALE_MS, RagSourceState, ReadyCourseError, SELF_PACED_START } from './types';

const DAY_MS = 86_400_000;
// Only the AI-teacher calendar's label (MentorCourse.minutesPerLesson is required): the planner is given ranges per lesson kind instead
// (PLANNER_LESSON_LENGTH) and every catalog lesson gets its own length in materializeCourse.
const MINUTES_PER_LESSON = LESSON_MINUTES_BY_KIND.LEARN.max;
const TASK_TYPES = ['QUIZ', 'SHORT_ANSWER', 'PRACTICAL', 'CASE_STUDY', 'MATCHING', 'PROJECT'];

// Goes into the planner's brief ("Extra instructions"). The admin's topic is trusted text; the documents themselves stay
// fenced as <source> data by the planner prompts.
export const BUILD_INSTRUCTIONS = [
  'This is a READY-MADE, self-paced paid course that a learner studies alone with the AI teacher.',
  'Build it ONLY from the supplied source documents: they are verified by the platform. Never add facts, numbers, names, prices or links that are not in the sources; leave out what the sources do not cover.',
  'Lessons differ in length by what they are and how much they cover: a short theory, a summary or a quiz is short, a main lesson with examples is longer, a practice task or project is the longest (the lesson rules give the minutes). A lesson never explains more than 20 minutes in one go; a bigger topic is split into two lessons.',
  `Teach in blocks: explain the idea, give at least ${MIN_EXAMPLES} different examples from the sources (simple, typical, harder), restate the one key point in a sentence, and only then ask one question. At most ${MAX_QUESTIONS} questions per lesson, never two in a row without teaching in between.`,
  'Practice is step-by-step work in the platform workspace where each step builds on the previous one; a learner who is stuck gets a hint, not the answer. Wrong answers are marked for review and come back at the end of the lesson.',
  'Every module has a clear goal and a measurable skill; the key point of a lesson is the same in its theory, its video and its practice.',
  'The course ends with the platform exam and certificate; do not invent another final exam.',
].join(' ');

export async function createReadyCourse(input: CreateReadyCourseInput, adminId: string): Promise<{ courseId: string }> {
  // Refuse early when nothing verified was picked, before anything is written.
  const docs = await loadVerifiedDocuments({ folderIds: input.folderIds, sourceKeys: input.sourceKeys });
  if (docs.length === 0) throw new ReadyCourseError(400, 'The picked folders and documents hold no verified (published) knowledge.', 'NO_VERIFIED_SOURCES');

  const courseId = await prisma.$transaction(async (tx) => {
    const course = await tx.course.create({
      data: {
        title: input.title,
        titleEn: input.title,
        description: input.topic,
        category: input.category,
        lessons: [],
        originalPrice: Math.round(input.priceGel * 100),
        status: 'DRAFT',
        deliveryMode: 'AI_AGENT_COURSE',
        billingType: input.billingType,
        language: input.teachingLocales.length > 1 ? 'BOTH' : input.teachingLocale === 'ka' ? 'GEORGIAN' : 'ENGLISH',
        teachingLanguages: input.teachingLocales,
        learnTools: [],
        mentorName: 'Aia',
      },
      select: { id: true },
    });
    const mentor = await tx.mentorCourse.create({
      data: {
        teacherId: adminId,
        title: input.title,
        audience: input.audience?.trim() || 'Adult learners who study on their own, from beginner level.',
        goals: input.topic,
        instructions: BUILD_INSTRUCTIONS,
        teachingLocale: input.teachingLocale,
        startDate: SELF_PACED_START,
        endDate: new Date(SELF_PACED_START.getTime() + (input.lessonCount - 1) * DAY_MS),
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        minutesPerLesson: MINUTES_PER_LESSON,
        taskTypes: TASK_TYPES,
        excludedDates: [],
        status: 'DRAFT',
        joinCode: crypto.randomBytes(5).toString('hex').toUpperCase(),
      },
      select: { id: true },
    });
    await tx.courseAgentConfig.create({
      data: {
        courseId: course.id,
        mentorCourseId: mentor.id,
        topic: input.topic,
        targetLanguage: input.teachingLocale,
        // Updates come from the knowledge hub on the admin's request (update.ts), not from the weekly web refresh.
        autoUpdateEnabled: false,
        autoPublish: false,
        ragBuildStatus: 'BUILDING',
        ragFolderIds: input.folderIds,
        ragSourceKeys: input.sourceKeys,
      },
    });
    return course.id;
  });
  launch(courseId);
  return { courseId };
}

/** Starts a failed (or a dead, stale) build again. Claimed atomically: two clicks never run two builds. */
export async function startReadyCourseBuild(courseId: string): Promise<void> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { status: true } });
  if (!course) throw new ReadyCourseError(404, 'Course not found.');
  if (course.status === 'PUBLISHED') throw new ReadyCourseError(409, 'A published course is changed with "update with new knowledge", not rebuilt.');
  // A rebuild replaces every lesson (and with them students' progress and homework): never once anyone has enrolled.
  if (await prisma.courseEnrollment.count({ where: { courseId } })) throw new ReadyCourseError(409, 'The course has students: change it with "update with new knowledge", a rebuild would erase their progress.', 'HAS_STUDENTS');
  const claimed = await prisma.courseAgentConfig.updateMany({
    where: {
      courseId,
      // Re-checked in the claim itself, so a publish or a first enrollment between the checks above and here still wins.
      course: { status: { not: 'PUBLISHED' }, enrollments: { none: {} } },
      OR: [{ ragBuildStatus: 'FAILED' }, { ragBuildStatus: 'READY' }, { ragBuildStatus: 'BUILDING', updatedAt: { lt: new Date(Date.now() - BUILD_STALE_MS) } }],
    },
    data: { ragBuildStatus: 'BUILDING', ragBuildError: null },
  });
  if (claimed.count === 0) throw new ReadyCourseError(409, 'This course is not agent-built, or its build is still running.', 'BUILD_RUNNING');
  launch(courseId);
}

function launch(courseId: string): void {
  setImmediate(() => {
    runReadyCourseBuild(courseId).catch((err) => console.error('[readyCourseAgent/build] unexpected failure', courseId, err));
  });
}

export async function runReadyCourseBuild(courseId: string): Promise<void> {
  try {
    const config = await prisma.courseAgentConfig.findUniqueOrThrow({ where: { courseId } });
    const mentorCourseId = config.mentorCourseId;
    if (!mentorCourseId) throw new Error('The course has no AI-teacher structure.');
    const docs = await loadVerifiedDocuments({ folderIds: config.ragFolderIds, sourceKeys: config.ragSourceKeys });
    if (docs.length === 0) throw new Error('No verified knowledge is left in the picked folders and documents.');

    // A rebuild starts from a clean source list: the plan below is replaced as a whole anyway.
    await prisma.mentorSourceDocument.deleteMany({ where: { courseId: mentorCourseId } });
    const state = await ingestDocuments(mentorCourseId, docs);
    if (Object.keys(state).length === 0) throw new Error('None of the verified documents could be read.');

    await prisma.mentorCourse.update({ where: { id: mentorCourseId }, data: { status: 'PLANNING', planError: null, planProgress: { step: 'structure', done: 0, total: 1 } } });
    await runCoursePlanning(mentorCourseId, { lessonLength: PLANNER_LESSON_LENGTH });
    const planned = await prisma.mentorCourse.findUniqueOrThrow({ where: { id: mentorCourseId }, select: { status: true, planError: true } });
    if (planned.status !== 'PLAN_READY') throw new Error(planned.planError || 'The course plan could not be generated.');

    await materializeCourse(courseId);
    await localizeCatalog(courseId);
    await prisma.courseAgentConfig.update({
      where: { courseId },
      data: { ragBuildStatus: 'READY', ragBuildError: null, ragSourceState: state as unknown as Prisma.InputJsonValue, ragSyncedAt: new Date() },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[readyCourseAgent/build] failed', courseId, message);
    await prisma.courseAgentConfig.update({ where: { courseId }, data: { ragBuildStatus: 'FAILED', ragBuildError: message.slice(0, 1000) } }).catch(() => undefined);
  }
}

/** Each document becomes one READY source document of the AI teacher (sequential: embeddings calls stay one at a time). */
export async function ingestDocuments(mentorCourseId: string, docs: readonly VerifiedDocument[], createdIds: string[] = []): Promise<RagSourceState> {
  const state: RagSourceState = {};
  for (const doc of docs) {
    const created = await prisma.mentorSourceDocument.create({
      data: { courseId: mentorCourseId, filename: doc.title, mimeType: 'text/plain', sizeBytes: Buffer.byteLength(doc.text), status: 'PROCESSING', note: 'Verified knowledge hub document' },
      select: { id: true },
    });
    createdIds.push(created.id);
    await processDocument(created.id, mentorCourseId, { kind: 'text', text: `${doc.title}\n\n${doc.text}` });
    const done = await prisma.mentorSourceDocument.findUnique({ where: { id: created.id }, select: { status: true } });
    if (done?.status === 'READY') state[doc.sourceFilename] = { hash: doc.hash, title: doc.title, mentorDocumentId: created.id };
  }
  return state;
}

export async function loadStudioTools(): Promise<StudioTool[]> {
  const entries = await listHubEntries('tools').catch(() => []);
  // Only a VERIFIED (published) tool is linked from a course: PENDING and TRASH entries are not live. This was `enabled` before PR 201.
  return entries.map((e) => ({ title: e.title, url: e.url, topics: `${e.topics}, ${e.title}`, enabled: e.stage === 'VERIFIED' }));
}

export function lessonText(lesson: { title: string; topics: string[]; objectives: string[] }): string {
  return [lesson.title, ...lesson.topics, ...lesson.objectives].join('\n');
}

/** Catalog sections / lessons, exam and knowledge version 1 from the AI teacher's plan. Only for a DRAFT course. */
export async function materializeCourse(courseId: string): Promise<void> {
  const config = await prisma.courseAgentConfig.findUniqueOrThrow({ where: { courseId }, select: { mentorCourseId: true, topic: true } });
  const mentorCourseId = config.mentorCourseId!;
  const [mentor, modules, tools] = await Promise.all([
    prisma.mentorCourse.findUniqueOrThrow({ where: { id: mentorCourseId }, select: { planSummary: true } }),
    prisma.mentorModule.findMany({ where: { courseId: mentorCourseId }, orderBy: { position: 'asc' }, include: { lessons: { orderBy: { position: 'asc' } } } }),
    loadStudioTools(),
  ]);
  if (modules.length === 0) throw new Error('The plan has no modules.');
  const summary = (mentor.planSummary as { courseSummary?: string } | null)?.courseSummary?.trim();
  const seconds = moduleLessonSeconds(modules);

  await prisma.$transaction(
    async (tx) => {
      const course = await tx.course.findUniqueOrThrow({ where: { id: courseId }, select: { status: true, description: true, title: true, _count: { select: { enrollments: true } } } });
      if (course.status === 'PUBLISHED') throw new Error('A published course is not rebuilt.');
      if (course._count.enrollments > 0) throw new Error('The course has students: a rebuild would erase their progress.');
      await tx.courseSection.deleteMany({ where: { courseId } });
      for (const [mi, mod] of modules.entries()) {
        const section = await tx.courseSection.create({ data: { courseId, title: mod.title, titleEn: mod.title, order: mod.position }, select: { id: true } });
        for (const [li, lesson] of mod.lessons.entries()) {
          const links = matchStudioLinks(lessonText(lesson), tools);
          const plan = lesson.plan as { homework?: { description?: string } } & Record<string, unknown>;
          const created = await tx.lesson.create({
            data: { sectionId: section.id, title: lesson.title, titleEn: lesson.title, durationSeconds: seconds[mi][li], order: li + 1, resources: links.map((l) => l.url), assignmentPrompt: plan.homework?.description ?? null },
            select: { id: true },
          });
          await tx.mentorLesson.update({ where: { id: lesson.id }, data: { catalogLessonId: created.id, plan: { ...plan, workspaceLinks: links } as Prisma.InputJsonValue } });
        }
      }
      if (summary && course.description === config.topic) await tx.course.update({ where: { id: courseId }, data: { description: summary.slice(0, 4000), descriptionEn: summary.slice(0, 4000) } });

      // The platform exam: AI questions on the course's lessons, Focus Guard proctoring (AI_AGENT_COURSE), QR certificate on a pass.
      const aiPromptContext = `Ask only about what this course teaches: ${modules.map((m) => m.title).join('; ')}. The course was built from verified sources; do not test outside knowledge.`.slice(0, 2000);
      await tx.exam.upsert({ where: { courseId }, create: { courseId, aiPromptContext }, update: { aiPromptContext } });

      await tx.mentorCourse.update({ where: { id: mentorCourseId }, data: { status: 'ACTIVE' } });

      // Knowledge version 1 = the modules as built (one item per module), the "before" of the first update.
      // A rebuild never deletes a version (publish.ts: versions are kept): the old one is superseded, an open proposal rejected.
      await tx.courseKnowledgeVersion.updateMany({ where: { courseId, status: 'PUBLISHED' }, data: { status: 'SUPERSEDED' } });
      await tx.courseKnowledgeVersion.updateMany({ where: { courseId, status: 'DRAFT' }, data: { status: 'REJECTED', rejectedReason: 'The course was rebuilt.' } });
      const last = await tx.courseKnowledgeVersion.findFirst({ where: { courseId }, orderBy: { version: 'desc' }, select: { version: true } });
      const now = new Date();
      const version = await tx.courseKnowledgeVersion.create({
        data: {
          courseId, version: (last?.version ?? 0) + 1, status: 'PUBLISHED', generatedBy: 'RAG_BUILD', publishedAt: now,
          summary: `Built from verified knowledge: ${modules.length} modules, ${modules.reduce((n, m) => n + m.lessons.length, 0)} lessons`,
          items: { create: modules.map((m) => moduleItem(m)) },
        },
        select: { id: true },
      });
      await tx.courseAgentConfig.update({ where: { courseId }, data: { activeKnowledgeVersionId: version.id } });
    },
    { timeout: 60_000 }
  );
}

/** The knowledge item that stands for one module (what the AI teacher's knowledge block and the Before / After review show). */
export function moduleItem(m: { position: number; title: string; summary: string; lessons: { title: string }[] }) {
  return {
    kind: 'MODULE',
    stableKey: `module:${m.position}`,
    payload: { title: m.title, summary: m.summary.slice(0, 1500), details: `Lessons: ${m.lessons.map((l) => l.title).join('; ')}`.slice(0, 2000) },
    confidence: 1,
    verified: true,
  };
}
