/**
 * Flagship "Startup English" course seed - the structure part: AI-teacher modules / lessons and the catalog sections /
 * lessons the player shows, linked one to one (MentorLesson.catalogLessonId, which the certificate gate counts).
 * An AI lesson is recognised by its curriculum slug (plan.seedKey) and keeps its own catalog lesson, so ids - and
 * students' progress and sessions - stay with the SAME content when lessons move. A catalog lesson the seed did not
 * make (an older video, someone's progress) is never rewritten. Surplus rows are removed only when nothing of a student (or a video) hangs on them; otherwise they are reported.
 * A lesson an admin edited in the teacher panel (teacherEdited) keeps its AI plan.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { CURRICULUM } from './curriculum';
import { lessonNotes, lessonPlan, sourcesOf } from './render';
import { lessonChunkIds } from './seedRag';

const DAY_MS = 86_400_000;
export const SELF_PACED_FROM = new Date('2026-01-01T00:00:00Z'); // past on purpose: every lesson is open
export const LESSON_SECONDS = 30 * 60;

export async function syncStructure(courseId: string, mentorCourseId: string, chunks: Map<string, string[]>, broken: Set<string>, warnings: string[]): Promise<void> {
  const sections = await prisma.courseSection.findMany({ where: { courseId }, orderBy: [{ order: 'asc' }, { id: 'asc' }], select: { id: true } });
  const catalogIds = new Set((await prisma.lesson.findMany({ where: { section: { courseId } }, select: { id: true } })).map((l) => l.id));
  const rows = await prisma.mentorLesson.findMany({ where: { courseId: mentorCourseId }, orderBy: { position: 'asc' }, select: { id: true, position: true, plan: true, catalogLessonId: true, teacherEdited: true } });
  // Park every row above the highest position, so (course, position) cannot collide while lessons are re-numbered.
  const parkAt = rows.reduce((max, r) => Math.max(max, r.position), 0) + 100;
  for (const [i, row] of rows.entries()) await prisma.mentorLesson.update({ where: { id: row.id }, data: { position: parkAt + i } });
  const unmatched = new Map(rows.map((r) => [r.id, r]));
  const match = (slug: string, at: number) => {
    const left = [...unmatched.values()];
    // The position fallback is only for a teacher-edited plan that no longer carries the slug.
    const row = left.find((r) => (r.plan as { seedKey?: string } | null)?.seedKey === slug) ?? left.find((r) => r.teacherEdited && r.position === at);
    if (row) unmatched.delete(row.id);
    return row;
  };
  let position = 0;
  const usedLessons = new Set<string>();
  for (const [mi, module] of CURRICULUM.entries()) {
    const moduleData = { title: module.titleEn, summary: module.summaryEn, weight: 1 };
    const mentorModule = await prisma.mentorModule.upsert({
      where: { courseId_position: { courseId: mentorCourseId, position: mi + 1 } },
      create: { courseId: mentorCourseId, position: mi + 1, ...moduleData },
      update: moduleData,
      select: { id: true },
    });
    const sectionData = { title: module.titleKa, titleEn: module.titleEn, order: mi + 1 };
    const existing = sections[mi];
    const sectionId = existing
      ? (await prisma.courseSection.update({ where: { id: existing.id }, data: sectionData, select: { id: true } })).id
      : (await prisma.courseSection.create({ data: { courseId, ...sectionData }, select: { id: true } })).id;

    for (const [li, lesson] of module.lessons.entries()) {
      position += 1;
      const usable = sourcesOf(lesson).filter((s) => !broken.has(s.key));
      const catalogData = {
        title: lesson.titleKa,
        titleEn: lesson.titleEn,
        order: li + 1,
        durationSeconds: LESSON_SECONDS,
        resources: usable.map((s) => s.url!),
        assignmentPrompt: lesson.taskKa,
        assignmentPromptEn: lesson.taskEn,
        conspectusKa: lessonNotes(lesson, 'ka', usable),
        conspectusEn: lessonNotes(lesson, 'en', usable),
        conspectusStatus: 'COMPLETED' as const,
      };
      const row = match(lesson.slug, position);
      const old = row?.catalogLessonId && catalogIds.has(row.catalogLessonId) && !usedLessons.has(row.catalogLessonId) ? row.catalogLessonId : null;
      const catalogId = old
        ? (await prisma.lesson.update({ where: { id: old }, data: { sectionId, ...catalogData }, select: { id: true } })).id
        : (await prisma.lesson.create({ data: { sectionId, ...catalogData }, select: { id: true } })).id;
      usedLessons.add(catalogId);

      const shared = {
        moduleId: mentorModule.id,
        catalogLessonId: catalogId,
        sourceChunkIds: lessonChunkIds([...lesson.sources.filter((k) => !broken.has(k)), `quiz-${module.slug}`], chunks),
      };
      const content = {
        kind: lesson.kind ?? ('LEARN' as const),
        title: lesson.titleEn,
        objectives: [lesson.goalEn, lesson.outcomeEn],
        topics: [module.titleEn, ...lesson.phrases.slice(0, 3)],
        plan: lessonPlan(module, lesson, usable) as unknown as Prisma.InputJsonValue,
      };
      if (!row) {
        await prisma.mentorLesson.create({ data: { courseId: mentorCourseId, position, date: new Date(SELF_PACED_FROM.getTime() + position * DAY_MS), ...shared, ...content } });
      } else {
        if (row.teacherEdited) warnings.push(`Lesson ${position} was edited by a teacher: its AI plan was left as it is.`);
        await prisma.mentorLesson.update({ where: { id: row.id }, data: { position, date: new Date(SELF_PACED_FROM.getTime() + position * DAY_MS), ...shared, ...(row.teacherEdited ? {} : content) } });
      }
    }
  }
  await pruneSurplus(courseId, mentorCourseId, position, [...unmatched.keys()], usedLessons, warnings);
}

async function pruneSurplus(courseId: string, mentorCourseId: string, lessonCount: number, surplusIds: string[], usedLessons: Set<string>, warnings: string[]): Promise<void> {
  const surplusMentor = await prisma.mentorLesson.findMany({ where: { id: { in: surplusIds } }, orderBy: { position: 'asc' }, select: { id: true, title: true, catalogLessonId: true, _count: { select: { sessions: true } } } });
  const stillLinked = new Set<string>();
  let after = lessonCount;
  for (const l of surplusMentor) {
    if (!l._count.sessions) {
      await prisma.mentorLesson.delete({ where: { id: l.id } });
      continue;
    }
    after += 1;
    await prisma.mentorLesson.update({ where: { id: l.id }, data: { position: after } });
    if (l.catalogLessonId) stillLinked.add(l.catalogLessonId);
    warnings.push(`Old AI lesson "${l.title}" has student sessions and was kept at position ${after}.`);
  }
  await prisma.mentorModule.deleteMany({ where: { courseId: mentorCourseId, position: { gt: CURRICULUM.length }, lessons: { none: {} } } });

  const surplus = await prisma.lesson.findMany({
    where: { section: { courseId }, id: { notIn: [...usedLessons] } },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
    select: { id: true, title: true, order: true, bunnyVideoId: true, _count: { select: { progress: true, submissions: true } } },
  });
  for (const [i, l] of surplus.entries()) {
    if (l.bunnyVideoId || l._count.progress || l._count.submissions || stillLinked.has(l.id)) {
      // Moved behind the new lessons, so it never takes one of the free first places.
      if (l.order < 100) await prisma.lesson.update({ where: { id: l.id }, data: { order: 100 + i } });
      warnings.push(`Old catalog lesson "${l.title}" has a video or student work and was kept.`);
    } else await prisma.lesson.delete({ where: { id: l.id } });
  }
  await prisma.courseSection.deleteMany({ where: { courseId, order: { gt: CURRICULUM.length }, lessons: { none: {} } } });
}
