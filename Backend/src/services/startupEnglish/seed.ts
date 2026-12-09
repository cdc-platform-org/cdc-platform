/**
 * Flagship "Startup English" course - the idempotent seed (CLI: scripts/seedStartupEnglishCourse.ts).
 * Exports: STARTUP_COURSE_ID, SeedOptions, SeedReport, seedStartupEnglish.
 *
 * Order: preconditions and link checks first (nothing is written when one fails, or in a dry run) -> knowledge hub
 * documents -> AI-teacher sources -> modules and lessons -> exam, course fields, agent config, weekly sources.
 * The course must exist; it is never created, deleted or published (a PUBLISHED course needs allowPublished).
 */
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { findForbiddenCopy } from '../../config/courseCopyStandards';
import { COURSE_AUDIENCE, COURSE_GOALS, COURSE_INSTRUCTIONS, COURSE_TOPIC, TEACHER_EXTRA } from './agentBrief';
import { CURRICULUM } from './curriculum';
import { DESCRIPTIONS, LOCALES } from './descriptions';
import { checkSources, SourceLinkCheck } from './linkCheck';
import { quizBank, sourceDocumentText } from './render';
import { COURSE_SOURCES } from './sources';
import { RagEntry, syncTeacherSources, upsertHubDocuments } from './seedRag';
import { LESSON_SECONDS, SELF_PACED_FROM, syncStructure } from './seedStructure';

export const STARTUP_COURSE_ID = '6b23e707-2478-4587-926b-a027b54be344';

export interface SeedOptions {
  courseId?: string;
  apply: boolean;
  /** Owner of the AI-teacher structure; needed only when the course has none yet. Must be an admin account. */
  teacherEmail?: string;
  /** Continue when a link check fails; that source is then left out of the course. */
  skipBroken?: boolean;
  allowPublished?: boolean;
  overwriteDescription?: boolean;
  check?: (url: string) => Promise<SourceLinkCheck>;
}

export interface SeedReport {
  courseId: string;
  courseTitle: string;
  applied: boolean;
  modules: number;
  lessons: number;
  sources: Array<{ key: string; sourceType: string; url: string | null; ok: boolean; reason: string | null }>;
  warnings: string[];
}

export function ragEntries(): RagEntry[] {
  const lessons = CURRICULUM.flatMap((m) => m.lessons);
  return [
    ...COURSE_SOURCES.map((source) => ({ source, text: sourceDocumentText(source, lessons) })),
    ...CURRICULUM.map(quizBank),
  ];
}

export async function seedStartupEnglish(options: SeedOptions): Promise<SeedReport> {
  for (const locale of LOCALES) {
    const bad = findForbiddenCopy(DESCRIPTIONS[locale], locale);
    if (bad.length) throw new Error(`Description (${locale}) uses a forbidden phrase: ${bad[0]}`);
  }
  const courseId = options.courseId ?? STARTUP_COURSE_ID;
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true, title: true, titleEn: true, status: true, description: true, originalPrice: true } });
  if (!course) throw new Error(`Course ${courseId} not found. (The seed never creates the course.)`);
  const warnings: string[] = [];
  if (course.status === 'PUBLISHED' && !options.allowPublished) throw new Error('The course is PUBLISHED: unpublish it first, or pass --allow-published to change a live course.');
  if (course.status !== 'DRAFT') warnings.push(`Course status is ${course.status}; the seed does not change it.`);
  if (course.originalPrice <= 0) warnings.push('The course has no price yet: set it before publishing.');

  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId }, select: { mentorCourseId: true } });
  let mentorCourseId = config?.mentorCourseId
    ? (await prisma.mentorCourse.findUnique({ where: { id: config.mentorCourseId }, select: { id: true } }))?.id ?? null
    : null;
  let teacherId: string | null = null;
  if (!mentorCourseId) {
    if (options.teacherEmail) {
      const teacher = await prisma.user.findUnique({ where: { email: options.teacherEmail }, select: { id: true, adminRole: true } });
      if (!teacher?.adminRole) throw new Error('--teacher-email must be an existing admin account.');
      teacherId = teacher.id;
    } else if (options.apply) {
      throw new Error('The course has no AI teacher yet: pass --teacher-email <admin email>.');
    } else {
      warnings.push('No AI teacher yet: --apply will need --teacher-email <admin email>.');
    }
  }

  const checks = await checkSources(COURSE_SOURCES, options.check);
  const broken = new Set([...checks].filter(([, c]) => !c.ok).map(([key]) => key));
  const entries = ragEntries();
  const report: SeedReport = {
    courseId,
    courseTitle: course.title,
    applied: false,
    modules: CURRICULUM.length,
    lessons: CURRICULUM.reduce((n, m) => n + m.lessons.length, 0),
    sources: entries.map(({ source }) => ({ key: source.key, sourceType: source.sourceType, url: source.url, ok: !broken.has(source.key), reason: checks.get(source.key)?.reason ?? null })),
    warnings,
  };
  if (!options.apply) return report;
  if (broken.size && !options.skipBroken) {
    throw new Error(`Links failed the check (nothing was written):\n${report.sources.filter((s) => !s.ok).map((s) => `  ${s.key}: ${s.url} - ${s.reason}`).join('\n')}\nFix them in services/startupEnglish/sources.ts, or pass --skip-broken.`);
  }

  const mentorData = { title: course.titleEn || course.title, audience: COURSE_AUDIENCE, goals: COURSE_GOALS, instructions: COURSE_INSTRUCTIONS, status: 'ACTIVE' as const };
  if (!mentorCourseId) {
    const created = await prisma.mentorCourse.create({
      data: {
        ...mentorData,
        teacherId: teacherId!,
        teachingLocale: 'ka',
        startDate: SELF_PACED_FROM,
        endDate: new Date('2036-01-01T00:00:00Z'),
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        minutesPerLesson: LESSON_SECONDS / 60,
        taskTypes: ['QUIZ', 'SHORT_ANSWER', 'PRACTICAL', 'CASE_STUDY', 'MATCHING', 'PROJECT'],
        excludedDates: [],
        joinCode: crypto.randomBytes(5).toString('hex').toUpperCase(),
      },
      select: { id: true },
    });
    mentorCourseId = created.id;
    // Linked at once, so a run that stops halfway is resumed instead of making a second structure.
    await prisma.courseAgentConfig.upsert({ where: { courseId }, create: { courseId, mentorCourseId, topic: COURSE_TOPIC, autoPublish: false }, update: { mentorCourseId } });
  } else {
    await prisma.mentorCourse.update({ where: { id: mentorCourseId }, data: mentorData });
  }

  await upsertHubDocuments(entries, checks);
  const chunks = await syncTeacherSources(mentorCourseId, entries.filter(({ source }) => !broken.has(source.key)));
  await syncStructure(courseId, mentorCourseId, chunks, broken, warnings);

  const aiPromptContext = `Ask only about what this course teaches: ${CURRICULUM.map((m) => m.titleEn).join('; ')}.`.slice(0, 2000);
  await prisma.exam.upsert({ where: { courseId }, create: { courseId, aiPromptContext }, update: { aiPromptContext } });
  await prisma.course.update({
    where: { id: courseId },
    data: {
      teachingLanguages: [...LOCALES],
      language: 'BOTH',
      learnTools: [],
      deliveryMode: 'AI_AGENT_COURSE',
      mentorName: 'Aia',
      maxCapacity: null,
      ...(options.overwriteDescription || !course.description?.trim() ? { description: DESCRIPTIONS.ka, descriptionEn: DESCRIPTIONS.en } : {}),
    },
  });
  const agentData = {
    mentorCourseId,
    topic: COURSE_TOPIC,
    targetLanguage: 'en',
    supportedLocales: [...LOCALES],
    descriptionByLocale: DESCRIPTIONS as unknown as Prisma.InputJsonValue,
    systemPromptExtra: TEACHER_EXTRA,
    autoPublish: false,
  };
  await prisma.courseAgentConfig.upsert({ where: { courseId }, create: { courseId, ...agentData, nextKnowledgeUpdateAt: new Date() }, update: agentData });
  await prisma.courseKnowledgeSource.createMany({
    data: COURSE_SOURCES.filter((s) => s.sourceType === 'article' && !broken.has(s.key)).map((s) => ({ courseId, url: s.url!, label: s.title.slice(0, 200), kind: 'PAGE' })),
    skipDuplicates: true,
  });
  report.applied = true;
  return report;
}
