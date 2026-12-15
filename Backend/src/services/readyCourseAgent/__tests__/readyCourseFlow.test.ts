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
import { createReadyCourse, createRagUpdateDraft, previewRagUpdate, publishCourseVersion, publishReadyCourse } from '..';
import { updateReadyCourseSettings } from '../publish';
import { startReadyCourseBuild } from '../build';

const suffix = randomUUID().slice(0, 8);
let folderId: string;
let adminId: string;
const courseIds: string[] = [];

const blueprint = (title: string) => ({
  kind: 'LEARN', title, summary: `${title} summary`, objectives: [`${title} objective`], topics: ['logo design'], flow: [{ step: 'Explain', minutes: 10 }],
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
        const { kind, title, objectives, topics, ...plan } = blueprint(`${part} lesson ${li + 1}`);
        await prisma.mentorLesson.create({
          data: { courseId: mentorCourseId, moduleId: mod.id, position, date: new Date(Date.UTC(2025, 0, position)), kind: kind as 'LEARN', title, objectives, topics, plan, sourceChunkIds: byName(part).chunks.map((c) => c.id) },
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

  (callJson as jest.Mock).mockResolvedValueOnce({ lessons: [blueprint('Variable fonts'), blueprint('Accessible type')] });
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
