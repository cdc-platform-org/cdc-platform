/**
 * "AI Business English for Startups" - creates the commercial course (idempotent; run by an admin through scripts/seedAiBusinessEnglish.ts).
 * Exports: SetupOptions, SetupReport, setupCourse.
 *
 * What exists afterwards (data in data/aiBusinessEnglish/course.ts):
 *  - the catalog Course, 300 GEL (30000 tetri), 9 teaching languages, DRAFT until published (--publish), so it can be bought with a card or
 *    activated with a 300 GEL gift card (the checkout covers it fully and enrolls - routes/payments/learningCheckout.ts);
 *  - catalog sections / lessons (5 modules, 15 lessons): what the certificate gate counts - NO Exam is attached on purpose (see course.ts);
 *  - the AI teacher: a MentorCourse with the same lessons (every lesson open from day one = self-paced), each linked to its catalog lesson
 *    (MentorLesson.catalogLessonId), and a CourseAgentConfig with the role-play instructions, official-sources-only monthly review,
 *    a 30-day news window and the lesson pass bar;
 *  - the official sources of the review, and a first published knowledge version (the "before" of the first review).
 * Re-running adds only what is missing; nothing an admin changed is overwritten, student data is never touched. All writes are ONE transaction.
 */
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { findForbiddenCopy } from '../../config/courseCopyStandards';
import { BASELINE_KNOWLEDGE, COURSE, DESCRIPTIONS, LESSON_COUNT, LOCALES, MENTOR_PROMPT, MODULES, OFFICIAL_SOURCES, REFRESH_TOPIC } from '../../data/aiBusinessEnglish/course';
import { isOfficialUrl } from '../knowledgeCurator/sourceRegistry';

export interface SetupOptions {
  apply: boolean;
  /** Put the course on sale (status PUBLISHED). Refused while the AI teacher structure is incomplete. */
  publish?: boolean;
  /** An existing ADMIN account that owns the MentorCourse (needed only when the mentor structure has to be created). */
  teacherEmail?: string;
  now?: Date;
  log?: (message: string) => void;
}

export interface SetupReport {
  courseId: string | null;
  status: string | null;
  created: string[];
  kept: string[];
  notes: string[];
}

const TASK_TYPES = ['QUIZ', 'SHORT_ANSWER', 'ESSAY', 'CALCULATION', 'CASE_STUDY', 'MATCHING', 'PRACTICAL', 'PROJECT'] as const;
const FLOW = [{ step: 'Warm-up and key phrases', minutes: 5 }, { step: 'Explanation with a real example', minutes: 10 }, { step: 'Guided practice', minutes: 10 }, { step: 'Check and feedback', minutes: 5 }];
// A start date in the past on purpose: every lesson date is already behind us, so no lesson is ever "not yet open" (self-paced).
const SELF_PACED_START = new Date('2025-01-01T00:00:00Z');
const SELF_PACED_END = new Date('2040-01-01T00:00:00Z');

export async function setupCourse(opts: SetupOptions): Promise<SetupReport> {
  const log = opts.log ?? (() => undefined);
  const now = opts.now ?? new Date();
  const report: SetupReport = { courseId: null, status: null, created: [], kept: [], notes: [] };
  const mark = (done: boolean, what: string) => {
    (done ? report.created : report.kept).push(what);
    log(`${done ? (opts.apply ? 'create' : 'would create') : 'keep  '} ${what}`);
  };

  // Copy standard (never "free N-day trial") and the official-host rule are checked before anything is written.
  for (const l of LOCALES) {
    const bad = findForbiddenCopy(DESCRIPTIONS[l], l);
    if (bad.length) throw new Error(`Description (${l}) uses a forbidden phrase: ${bad[0]}`);
  }
  for (const s of OFFICIAL_SOURCES) if (!isOfficialUrl(s.url)) throw new Error(`Source is not on the official allow-list: ${s.url}`);

  const teacher = opts.teacherEmail ? await prisma.user.findUnique({ where: { email: opts.teacherEmail }, select: { id: true, adminRole: true } }) : null;
  if (opts.teacherEmail && !teacher?.adminRole) throw new Error('--teacher-email must be an existing admin account.');

  const existing = await prisma.course.findFirst({ where: { titleEn: COURSE.titleEn }, include: { agentConfig: true } });
  report.courseId = existing?.id ?? null;
  report.status = existing?.status ?? null;
  mark(!existing, `course "${COURSE.titleEn}" - ${COURSE.priceTetri / 100} GEL`);
  if (!opts.apply) {
    mark(!existing, `${LESSON_COUNT} catalog lessons in ${MODULES.length} sections, AI teacher structure, agent config, ${OFFICIAL_SOURCES.length} official sources, baseline knowledge`);
    return report;
  }

  await prisma.$transaction(async (tx) => {
    const course =
      existing ??
      (await tx.course.create({
        data: {
          title: COURSE.titleKa,
          titleEn: COURSE.titleEn,
          description: DESCRIPTIONS.ka,
          descriptionEn: DESCRIPTIONS.en,
          category: COURSE.category,
          skillsTaught: [...COURSE.skillsTaught],
          lessons: [],
          originalPrice: COURSE.priceTetri,
          status: 'DRAFT',
          mentorName: COURSE.mentorName,
          mentorTitle: COURSE.mentorTitle,
          language: 'BOTH',
          teachingLanguages: [...LOCALES],
          learnTools: [],
          // Led by the AI teacher, self-paced: a ready-made AI course, never a live workshop (catalog tab, admin list, Focus Guard).
          deliveryMode: 'AI_AGENT_COURSE',
        },
      }));
    report.courseId = course.id;
    report.status = course.status;

    // 1) Catalog sections and lessons: what the course completion / certificate gate counts.
    const catalogIds: string[] = [];
    if ((await tx.courseSection.count({ where: { courseId: course.id } })) === 0) {
      for (const [mi, m] of MODULES.entries()) {
        const section = await tx.courseSection.create({ data: { courseId: course.id, title: m.title, titleEn: m.title, order: mi + 1 } });
        for (const [li, l] of m.lessons.entries()) {
          const created = await tx.lesson.create({ data: { sectionId: section.id, title: l.title, titleEn: l.title, durationSeconds: l.minutes * 60, order: li + 1 } });
          catalogIds.push(created.id);
        }
      }
      mark(true, `${catalogIds.length} catalog lessons`);
    } else {
      const lessons = await tx.lesson.findMany({ where: { section: { courseId: course.id } }, orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }], select: { id: true } });
      if (lessons.length === LESSON_COUNT) catalogIds.push(...lessons.map((l) => l.id));
      else report.notes.push(`The catalog has ${lessons.length} lessons (expected ${LESSON_COUNT}): the AI lessons were not linked to it.`);
      mark(false, 'catalog lessons');
    }

    // 2) The AI teacher's structure (MentorCourse), only when no agent structure is linked yet.
    let config = existing?.agentConfig ?? (await tx.courseAgentConfig.findUnique({ where: { courseId: course.id } }));
    let mentorCourseId = config?.mentorCourseId ?? null;
    if (!mentorCourseId) {
      if (!teacher) {
        report.notes.push('The AI teacher structure was NOT created: pass --teacher-email <admin email>.');
      } else {
        const mc = await tx.mentorCourse.create({
          data: {
            teacherId: teacher.id,
            title: COURSE.titleEn,
            audience: 'Startup founders and professionals who must pitch, write and negotiate with international investors and clients in English.',
            goals: 'Pitch clearly, write effective investor and client emails, negotiate and answer live questions in business English.',
            instructions: "Practice language is English; explain in the learner's language. Use the course agent instructions for role-play.",
            teachingLocale: 'ka',
            startDate: SELF_PACED_START,
            endDate: SELF_PACED_END,
            weekdays: [1, 2, 3, 4, 5, 6, 7],
            minutesPerLesson: 30,
            taskTypes: [...TASK_TYPES],
            excludedDates: [],
            status: 'ACTIVE',
            joinCode: crypto.randomBytes(5).toString('hex').toUpperCase(),
          },
        });
        mentorCourseId = mc.id;
        let position = 0;
        for (const [mi, m] of MODULES.entries()) {
          const mod = await tx.mentorModule.create({ data: { courseId: mc.id, position: mi + 1, title: m.title, summary: m.summary, weight: 1 } });
          for (const l of m.lessons) {
            position += 1;
            await tx.mentorLesson.create({
              data: {
                courseId: mc.id, moduleId: mod.id, position, date: new Date(SELF_PACED_START.getTime() + position * 86_400_000), kind: l.kind, title: l.title,
                objectives: l.objectives, topics: l.topics, sourceChunkIds: [], catalogLessonId: catalogIds[position - 1] ?? null,
                plan: { summary: l.summary, flow: FLOW, realWorldExample: l.example, practiceIdeas: l.practice, homework: { description: l.homework[0], deliverable: l.homework[1] }, sourceHeadings: [] } as unknown as Prisma.InputJsonValue,
              },
            });
          }
        }
        mark(true, `AI teacher structure (${LESSON_COUNT} lessons, all open)`);
      }
    } else {
      mark(false, 'AI teacher structure');
    }

    // 3) Agent config: role-play instructions, official-only monthly review, 30-day window, lesson pass bar.
    if (!config) {
      const due = new Date(now.getTime() + COURSE.reviewIntervalDays * 86_400_000);
      config = await tx.courseAgentConfig.create({
        data: {
          courseId: course.id, mentorCourseId, topic: REFRESH_TOPIC, targetLanguage: 'en', descriptionByLocale: DESCRIPTIONS as unknown as Prisma.InputJsonValue,
          systemPromptExtra: MENTOR_PROMPT, autoUpdateEnabled: true, autoPublish: false, updateIntervalDays: COURSE.reviewIntervalDays,
          officialSourcesOnly: true, newsWindowDays: COURSE.reviewIntervalDays, lessonPassScore: COURSE.lessonPassScore,
          lastReviewedAt: now, nextReviewDueAt: due, nextKnowledgeUpdateAt: due,
        },
      });
      mark(true, 'AI teacher settings (role-play, official sources only, 30-day review, pass bar)');
    } else {
      if (!config.mentorCourseId && mentorCourseId) await tx.courseAgentConfig.update({ where: { courseId: course.id }, data: { mentorCourseId } });
      mark(false, 'AI teacher settings');
    }

    // 4) Official sources of the review (only the missing ones).
    let addedSources = 0;
    for (const s of OFFICIAL_SOURCES) {
      const have = await tx.courseKnowledgeSource.findUnique({ where: { courseId_url: { courseId: course.id, url: s.url } }, select: { id: true } });
      if (!have) {
        await tx.courseKnowledgeSource.create({ data: { courseId: course.id, ...s } });
        addedSources += 1;
      }
    }
    mark(addedSources > 0, `${addedSources} official source(s)`);

    // 5) The first published knowledge version: the "before" the first review compares against.
    if ((await tx.courseKnowledgeVersion.count({ where: { courseId: course.id } })) === 0) {
      const version = await tx.courseKnowledgeVersion.create({
        data: {
          courseId: course.id, version: 1, status: 'PUBLISHED', generatedBy: 'SEED', summary: `${BASELINE_KNOWLEDGE.length} general phrases, methods and tools`, publishedAt: now,
          items: { create: BASELINE_KNOWLEDGE.map((i) => ({ kind: i.kind, stableKey: i.stableKey, payload: { title: i.title, summary: i.summary, ...(i.details ? { details: i.details } : {}) }, confidence: 0.5, verified: false })) },
        },
      });
      await tx.courseAgentConfig.update({ where: { courseId: course.id }, data: { activeKnowledgeVersionId: version.id } });
      mark(true, 'baseline knowledge version 1');
    } else {
      mark(false, 'baseline knowledge');
    }

    // 6) On sale only when the course is complete (price, lessons, a working AI teacher) and the admin asked for it.
    if (opts.publish && course.status !== 'PUBLISHED') {
      // Complete = the price, ALL catalog lessons, and every AI-teacher lesson linked to its catalog lesson (an unlinked lesson could never count towards the certificate).
      const catalogIds = (await tx.lesson.findMany({ where: { section: { courseId: course.id } }, select: { id: true } })).map((l) => l.id);
      // Linked to a catalog lesson that STILL exists in this course (a deleted and re-created lesson leaves a dangling link).
      const linkedLessons = mentorCourseId ? await tx.mentorLesson.count({ where: { courseId: mentorCourseId, catalogLessonId: { in: catalogIds } } }) : 0;
      if (mentorCourseId && catalogIds.length === LESSON_COUNT && linkedLessons === LESSON_COUNT) {
        await tx.course.update({ where: { id: course.id }, data: { status: 'PUBLISHED' } });
        report.status = 'PUBLISHED';
        mark(true, 'status PUBLISHED');
      } else {
        report.notes.push('NOT published: the AI teacher structure or the catalog lessons are incomplete.');
      }
    }
  }, { timeout: 60_000 });

  return report;
}
