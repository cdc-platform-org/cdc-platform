/**
 * Ready-made course agent end to end on the real test database: build from verified knowledge only, publish rules,
 * then an update that re-plans ONLY the module whose source changed and rewrites its lessons in place on publish.
 * The two model calls (the planner and the module re-plan) are mocked; document ingestion (chunking) is real.
 */
import { randomUUID } from 'crypto';

jest.mock('../../courseMentorAgent/curriculumPlanner', () => {
  const actual = jest.requireActual('../../courseMentorAgent/curriculumPlanner');
  return { ...actual, runCoursePlanning: jest.fn(), callJson: jest.fn() };
});
jest.mock('../../updateNotifications', () => ({ notifyCoursePublished: jest.fn() }));

import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { callJson, runCoursePlanning } from '../../courseMentorAgent/curriculumPlanner';
import { createReadyCourse, createRagUpdateDraft, previewRagUpdate, publishCourseVersion, publishReadyCourse, recomputeLegacyDurations } from '..';
import { LEGACY_FIXED_LESSON_SECONDS, PLANNER_LESSON_LENGTH } from '../../learning/lessonDuration';
import { updateReadyCourseSettings } from '../publish';
import { startReadyCourseBuild } from '../build';

const suffix = randomUUID().slice(0, 8);
let folderId: string;
let adminId: string;
const courseIds: string[] = [];

const blueprint = (title: string, kind = 'LEARN') => ({
  kind, title, summary: `${title} summary`, objectives: [`${title} objective`], topics: ['logo design'], flow: [{ step: 'Explain', minutes: 10 }],
  realWorldExample: 'example', practiceIdeas: [{ type: 'quiz', description: 'check', difficulty: 'easy' }], homework: { description: `${title} homework`, deliverable: 'file' }, sourceHeadings: [],
});

async function addDoc(key: string, text: string, status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
  await prisma.cdcKnowledgeDocument.create({ data: { sourceFilename: key, chunkIndex: 0, totalChunks: 1, content: text, title: key, folderId, status } });
}

beforeAll(async () => {
  adminId = (await createUser({ adminRole: 'SUPER_ADMIN' })).id;
  folderId = (await prisma.knowledgeFolder.create({ data: { slug: `ready-test-${suffix}`, nameKa: 'ტესტი', nameEn: 'Test' } })).id;
  await addDoc(`rt-${suffix}/colors`, '# Colour theory\nWarm and cool colours, contrast and harmony for logo design.');
  await addDoc(`rt-${suffix}/type`, '# Typography\nSerif and sans-serif fonts, hierarchy and spacing.');
  await addDoc(`rt-${suffix}/pending`, '# Unverified\nThis draft must never reach a course.', 'DRAFT');

  // The planner: two modules, each lesson citing chunks of ONE source document.
  (runCoursePlanning as jest.Mock).mockImplementation(async (mentorCourseId: string) => {
    const docs = await prisma.mentorSourceDocument.findMany({ where: { courseId: mentorCourseId }, include: { chunks: true }, orderBy: { filename: 'asc' } });
    const byName = (part: string) => docs.find((d) => d.filename.includes(part))!;
    let position = 0;
    for (const [mi, part] of ['colors', 'type'].entries()) {
      const mod = await prisma.mentorModule.create({ data: { courseId: mentorCourseId, position: mi + 1, title: `Module ${part}`, summary: `About ${part}`, weight: 1 } });
      for (let li = 0; li < 2; li++) {
        position += 1;
        // A main lesson, then a practice day (colours) or the course's final project (type): lengths must differ by kind.
        const { kind, title, objectives, topics, ...plan } = blueprint(`${part} lesson ${li + 1}`, li === 0 ? 'LEARN' : part === 'colors' ? 'PRACTICE' : 'PROJECT');
        await prisma.mentorLesson.create({
          data: { courseId: mentorCourseId, moduleId: mod.id, position, date: new Date(Date.UTC(2025, 0, position)), kind: kind as 'LEARN' | 'PRACTICE' | 'PROJECT', title, objectives, topics, plan, sourceChunkIds: byName(part).chunks.map((c) => c.id) },
        });
      }
    }
    await prisma.mentorCourse.update({ where: { id: mentorCourseId }, data: { status: 'PLAN_READY', planSummary: { courseSummary: 'A short course on colour and type.' } } });
  });
});

afterAll(async () => {
  for (const id of courseIds) {
    const cfg = await prisma.courseAgentConfig.findUnique({ where: { courseId: id }, select: { mentorCourseId: true } });
    await prisma.course.delete({ where: { id } }).catch(() => undefined);
    if (cfg?.mentorCourseId) await prisma.mentorCourse.delete({ where: { id: cfg.mentorCourseId } }).catch(() => undefined);
  }
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { folderId } });
  await prisma.knowledgeFolder.delete({ where: { id: folderId } }).catch(() => undefined);
  await prisma.user.delete({ where: { id: adminId } }).catch(() => undefined);
  await prisma.$disconnect();
});

test('builds a DRAFT course from verified knowledge only, then publishes it with one click; monthly is refused', async () => {
  const { courseId } = await createReadyCourse(
    { title: `Design ${suffix}`, topic: 'Graphic design basics: colour and type', category: 'Design', folderIds: [folderId], sourceKeys: [], priceGel: 99, billingType: 'ONE_TIME', lessonCount: 4, teachingLocale: 'ka', teachingLocales: ['ka'] },
    adminId
  );
  courseIds.push(courseId);
  // The build runs in the background (as in production): wait until it leaves BUILDING.
  for (let i = 0; i < 100; i++) {
    const cfg = await prisma.courseAgentConfig.findUniqueOrThrow({ where: { courseId } });
    if (cfg.ragBuildStatus !== 'BUILDING') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const course = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, include: { exam: true, agentConfig: true, sections: { include: { lessons: true }, orderBy: { order: 'asc' } } } });
  expect(course.agentConfig?.ragBuildStatus).toBe('READY');
  expect(course.status).toBe('DRAFT');
  expect(course.deliveryMode).toBe('AI_AGENT_COURSE');
  expect(course.originalPrice).toBe(9900);
  expect(course.description).toBe('A short course on colour and type.');
  expect(course.sections.map((s) => s.title)).toEqual(['Module colors', 'Module type']);
  expect(course.sections.flatMap((s) => s.lessons)).toHaveLength(4);
  // Lesson lengths follow each lesson's kind and content, never the old fixed 35:00 (learning/lessonDuration.ts).
  expect(runCoursePlanning).toHaveBeenCalledWith(expect.any(String), { lessonLength: PLANNER_LESSON_LENGTH });
  const [learn1, practice, learn2, finalProject] = course.sections.flatMap((s) => s.lessons.sort((a, b) => a.order - b.order)).map((l) => l.durationSeconds);
  for (const seconds of [learn1, learn2]) {
    expect(seconds).toBeGreaterThanOrEqual(15 * 60);
    expect(seconds).toBeLessThanOrEqual(20 * 60);
  }
  expect(practice).toBeGreaterThanOrEqual(20 * 60);
  expect(practice).toBeLessThanOrEqual(25 * 60);
  expect(finalProject).toBeGreaterThanOrEqual(20 * 60);
  expect(finalProject).toBeLessThanOrEqual(30 * 60);
  expect([learn1, practice, learn2, finalProject]).not.toContain(LEGACY_FIXED_LESSON_SECONDS);
  expect(practice).toBeGreaterThan(learn1);
  expect((await prisma.mentorCourse.findUniqueOrThrow({ where: { id: course.agentConfig!.mentorCourseId! } })).minutesPerLesson).not.toBe(35);
  expect(course.exam?.aiPromptContext).toContain('Module colors');
  const state = course.agentConfig!.ragSourceState as Record<string, unknown>;
  expect(Object.keys(state).sort()).toEqual([`rt-${suffix}/colors`, `rt-${suffix}/type`]); // the DRAFT document never got in
  const mentorDocs = await prisma.mentorSourceDocument.findMany({ where: { courseId: course.agentConfig!.mentorCourseId! } });
  expect(mentorDocs.map((d) => d.status)).toEqual(['READY', 'READY']);

  await updateReadyCourseSettings(courseId, { billingType: 'MONTHLY' });
  await expect(publishReadyCourse(courseId)).rejects.toMatchObject({ status: 409, code: 'MONTHLY_NOT_AVAILABLE' });
  await updateReadyCourseSettings(courseId, { billingType: 'ONE_TIME' });
  await publishReadyCourse(courseId);
  expect((await prisma.course.findUniqueOrThrow({ where: { id: courseId } })).status).toBe('PUBLISHED');
});

test('an update re-plans only the module whose source changed, as version N+1, and rewrites its lessons in place', async () => {
  const courseId = courseIds[0];
  expect((await previewRagUpdate(courseId)).upToDate).toBe(true);
  const lessonsBefore = await prisma.lesson.findMany({ where: { section: { courseId } }, orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }] });

  await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: `rt-${suffix}/type` }, data: { content: '# Typography 2027\nVariable fonts and accessible type sizes.' } });
  const preview = await previewRagUpdate(courseId);
  expect(preview.changed.map((c) => c.key)).toEqual([`rt-${suffix}/type`]);
  expect(preview.outdatedModules.map((m) => m.position)).toEqual([2]);

  // An admin set the second lesson of module 2 by hand: the update must keep that; the first one still has the agent's estimate.
  await prisma.lesson.update({ where: { id: lessonsBefore[3].id }, data: { durationSeconds: 1000 } });
  (callJson as jest.Mock).mockResolvedValueOnce({ lessons: [blueprint('Variable fonts', 'REVIEW'), blueprint('Accessible type', 'PROJECT')] });
  const { versionId } = await createRagUpdateDraft(courseId);
  expect(callJson).toHaveBeenCalledTimes(1); // module 1 was not touched
  const draft = await prisma.courseKnowledgeVersion.findUniqueOrThrow({ where: { id: versionId }, include: { items: true } });
  expect(draft.status).toBe('DRAFT');
  expect(draft.version).toBe(2);
  expect(draft.items.map((i) => i.stableKey).sort()).toEqual(['module:1', 'module:2']);
  // Nothing is live before the admin decides.
  expect((await prisma.lesson.findMany({ where: { section: { courseId } } })).map((l) => l.title).sort()).toEqual(lessonsBefore.map((l) => l.title).sort());
  await expect(createRagUpdateDraft(courseId)).rejects.toMatchObject({ code: 'DRAFT_OPEN' });

  await publishCourseVersion(versionId, adminId);
  const lessonsAfter = await prisma.lesson.findMany({ where: { section: { courseId } }, orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }] });
  expect(lessonsAfter.map((l) => l.id)).toEqual(lessonsBefore.map((l) => l.id)); // same lessons: progress and certificates stay
  expect(lessonsAfter.map((l) => l.title)).toEqual(['colors lesson 1', 'colors lesson 2', 'Variable fonts', 'Accessible type']);
  // The re-planned lesson (now a REVIEW day) gets a new estimate; the hand-set length stays; untouched modules keep theirs.
  expect(lessonsAfter[2].durationSeconds).toBeGreaterThanOrEqual(10 * 60);
  expect(lessonsAfter[2].durationSeconds).toBeLessThanOrEqual(15 * 60);
  expect(lessonsAfter[3].durationSeconds).toBe(1000);
  expect(lessonsAfter[0].durationSeconds).toBe(lessonsBefore[0].durationSeconds);
  const cfg = await prisma.courseAgentConfig.findUniqueOrThrow({ where: { courseId } });
  expect(cfg.activeKnowledgeVersionId).toBe(versionId);
  expect((await previewRagUpdate(courseId)).upToDate).toBe(true);
  // The old text of the changed document is gone from the AI teacher's sources; two sources remain.
  expect(await prisma.mentorSourceDocument.count({ where: { courseId: cfg.mentorCourseId! } })).toBe(2);

  // Once a student enrolled, even an unpublished course is never rebuilt (it would erase their progress).
  const learner = await createUser();
  await prisma.course.update({ where: { id: courseId }, data: { status: 'DRAFT' } });
  await prisma.courseEnrollment.create({ data: { userId: learner.id, courseId } });
  await expect(startReadyCourseBuild(courseId)).rejects.toMatchObject({ code: 'HAS_STUDENTS' });
  await prisma.courseEnrollment.deleteMany({ where: { courseId } });
  await prisma.user.delete({ where: { id: learner.id } });
});

test('recompute: only lessons stuck at the old 35:00 change, a real AI video length wins, a dry run writes nothing', async () => {
  const courseId = courseIds[0];
  const lessons = await prisma.lesson.findMany({ where: { section: { courseId } }, orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }] });
  const video = { mp4Url: 'https://x/v.mp4', seconds: 1043.4, checkpoints: [], renderedAt: '2026-12-20T00:00:00Z' };
  await prisma.lesson.update({ where: { id: lessons[0].id }, data: { durationSeconds: LEGACY_FIXED_LESSON_SECONDS } });
  await prisma.lesson.update({ where: { id: lessons[1].id }, data: { durationSeconds: LEGACY_FIXED_LESSON_SECONDS, generatedContent: { interactive: { ka: video } } } });

  const dry = await recomputeLegacyDurations(courseId, { dryRun: true });
  expect(dry.applied).toBe(false);
  expect(dry.candidates).toBe(2);
  expect(dry.changes.map((c) => [c.lessonId, c.fromSeconds, c.source])).toEqual([[lessons[0].id, LEGACY_FIXED_LESSON_SECONDS, 'ESTIMATE'], [lessons[1].id, LEGACY_FIXED_LESSON_SECONDS, 'VIDEO']]);
  expect(dry.changes[1].toSeconds).toBe(1043);
  expect((await prisma.lesson.findUniqueOrThrow({ where: { id: lessons[0].id } })).durationSeconds).toBe(LEGACY_FIXED_LESSON_SECONDS);

  const done = await recomputeLegacyDurations(courseId, { dryRun: false });
  expect(done.applied).toBe(true);
  const after = await prisma.lesson.findMany({ where: { section: { courseId } }, orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }] });
  expect(after[0].durationSeconds).toBeGreaterThanOrEqual(15 * 60);
  expect(after[0].durationSeconds).toBeLessThanOrEqual(20 * 60);
  expect(after[1].durationSeconds).toBe(1043);
  expect(after[3].durationSeconds).toBe(1000); // hand-set, never touched
  expect((await recomputeLegacyDurations(courseId, { dryRun: true })).candidates).toBe(0);
});

test('recompute refuses a course the agent did not build', async () => {
  const plain = await prisma.course.create({ data: { title: `Plain ${suffix}`, description: 'd', category: 'Design', originalPrice: 0, lessons: [] }, select: { id: true } });
  courseIds.push(plain.id);
  await expect(recomputeLegacyDurations(plain.id, { dryRun: true })).rejects.toMatchObject({ status: 409, code: 'NOT_AGENT_BUILT' });
  await expect(recomputeLegacyDurations(randomUUID(), { dryRun: true })).rejects.toMatchObject({ status: 404 });
});
