// The flagship course seed against the real test database: a dry run writes nothing, a second apply changes no ids or
// counts, the course stays DRAFT, a broken link writes nothing. Link checks are faked and embeddings are off.
jest.mock('../../courseMentorAgent/embeddings', () => ({ ...jest.requireActual('../../courseMentorAgent/embeddings'), isEmbeddingConfigured: () => false }));

import { prisma } from '../../../lib/prisma';
import { createCourse, createUser } from '../../../test/factories';
import { CURRICULUM } from '../curriculum';
import { ragEntries, seedStartupEnglish } from '../seed';
import { hubFileName } from '../seedRag';
import { COURSE_SOURCES } from '../sources';

jest.setTimeout(120_000);

const alive = async () => ({ ok: true, reason: null, checkedAt: new Date() });
const LESSONS = CURRICULUM.reduce((n, m) => n + m.lessons.length, 0);
const hubNames = ragEntries().map((e) => hubFileName(e.source.key));
let courseId = '';
let teacherId = '';
let teacherEmail = '';

const removeHub = () => prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { in: hubNames } } });

async function snapshot() {
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId } });
  const mentorCourseId = config?.mentorCourseId ?? '-';
  const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id).sort();
  const byId = { select: { id: true } } as const;
  return {
    mentorCourseId,
    sections: ids(await prisma.courseSection.findMany({ where: { courseId }, ...byId })),
    lessons: ids(await prisma.lesson.findMany({ where: { section: { courseId } }, ...byId })),
    mentorModules: ids(await prisma.mentorModule.findMany({ where: { courseId: mentorCourseId }, ...byId })),
    mentorLessons: ids(await prisma.mentorLesson.findMany({ where: { courseId: mentorCourseId }, ...byId })),
    teacherSources: ids(await prisma.mentorSourceDocument.findMany({ where: { courseId: mentorCourseId }, ...byId })),
    hubDocuments: ids(await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { in: hubNames } }, ...byId })),
    weeklySources: await prisma.courseKnowledgeSource.count({ where: { courseId } }),
    exams: await prisma.exam.count({ where: { courseId } }),
  };
}

beforeAll(async () => {
  await removeHub();
  const teacher = await createUser({ adminRole: 'SUPER_ADMIN' });
  teacherId = teacher.id;
  teacherEmail = teacher.email;
  const course = await createCourse({ instructorId: teacher.id });
  courseId = course.id;
  await prisma.course.update({ where: { id: courseId }, data: { status: 'DRAFT', description: '' } });
});

afterAll(async () => {
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId } });
  await prisma.exam.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { id: courseId } });
  if (config?.mentorCourseId) await prisma.mentorCourse.deleteMany({ where: { id: config.mentorCourseId } });
  await removeHub();
  await prisma.user.deleteMany({ where: { id: teacherId } });
  await prisma.$disconnect();
});

it('writes nothing in a dry run', async () => {
  const before = await snapshot();
  const report = await seedStartupEnglish({ apply: false, courseId, teacherEmail, check: alive });
  expect(report).toMatchObject({ applied: false, modules: 7, lessons: LESSONS });
  expect(await snapshot()).toEqual(before);
});

it('writes nothing when a link is broken', async () => {
  const before = await snapshot();
  const broken = COURSE_SOURCES[0].url;
  const check = async (url: string) => ({ ok: url !== broken, reason: url === broken ? 'HTTP 404' : null, checkedAt: new Date() });
  await expect(seedStartupEnglish({ apply: true, courseId, teacherEmail, check })).rejects.toThrow('nothing was written');
  expect(await snapshot()).toEqual(before);
});

it('builds the course once and keeps every id on the second run', async () => {
  await seedStartupEnglish({ apply: true, courseId, teacherEmail, check: alive });
  const first = await snapshot();
  expect(first.sections).toHaveLength(7);
  expect(first.lessons).toHaveLength(LESSONS);
  expect(first.mentorLessons).toHaveLength(LESSONS);
  expect(first.hubDocuments).toHaveLength(hubNames.length);
  expect(first.teacherSources).toHaveLength(hubNames.length);
  expect(first.exams).toBe(1);

  await seedStartupEnglish({ apply: true, courseId, check: alive });
  expect(await snapshot()).toEqual(first);

  const course = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, include: { agentConfig: true } });
  expect(course).toMatchObject({ status: 'DRAFT', language: 'BOTH', deliveryMode: 'AI_AGENT_COURSE' });
  expect(course.teachingLanguages).toHaveLength(9);
  expect(course.agentConfig?.autoPublish).toBe(false);
  const unlinked = await prisma.mentorLesson.count({ where: { courseId: first.mentorCourseId, catalogLessonId: null } });
  expect(unlinked).toBe(0);
  const record = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: hubFileName(COURSE_SOURCES[0].key) } });
  expect(record).toMatchObject({ sourceType: COURSE_SOURCES[0].sourceType, moduleSlug: COURSE_SOURCES[0].moduleSlug, sourceUrl: COURSE_SOURCES[0].url, status: 'PUBLISHED' });
  expect(record.verifiedAt).toBeTruthy();
});

it('keeps each lesson with its own content when positions moved, and never rewrites a lesson it did not make', async () => {
  const before = await snapshot();
  const aiLessons = () => prisma.mentorLesson.findMany({ where: { courseId: before.mentorCourseId }, orderBy: { position: 'asc' }, select: { id: true, position: true, catalogLessonId: true } });
  const original = await aiLessons();
  // Lessons 1 and 2 swapped, as after a curriculum change.
  for (const [row, position] of [[original[0], 500], [original[1], 1], [original[0], 2]] as const) await prisma.mentorLesson.update({ where: { id: row.id }, data: { position } });
  const section = await prisma.courseSection.findFirstOrThrow({ where: { courseId, order: 1 } });
  const old = await prisma.lesson.create({ data: { sectionId: section.id, title: 'Old recorded lesson', order: 1, durationSeconds: 60, bunnyVideoId: 'video-1' } });

  const report = await seedStartupEnglish({ apply: true, courseId, check: alive });

  expect(await aiLessons()).toEqual(original);
  const kept = await prisma.lesson.findUniqueOrThrow({ where: { id: old.id } });
  expect(kept).toMatchObject({ title: 'Old recorded lesson', bunnyVideoId: 'video-1' });
  expect(kept.order).toBeGreaterThanOrEqual(100);
  expect(report.warnings.join(' ')).toContain('Old recorded lesson');
  await prisma.lesson.delete({ where: { id: old.id } });
});

it('keeps quiz answers out of the public knowledge list', async () => {
  const docs = await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { in: hubNames } }, select: { sourceType: true, visibility: true, _count: { select: { chunks: true } } } });
  for (const doc of docs) {
    expect(doc.visibility).toBe(doc.sourceType === 'quiz_bank' ? 'INTERNAL' : 'PUBLIC');
    expect(doc._count.chunks).toBeGreaterThan(0);
  }
});

it('refuses to change a published course without the flag', async () => {
  await prisma.course.update({ where: { id: courseId }, data: { status: 'PUBLISHED' } });
  await expect(seedStartupEnglish({ apply: true, courseId, check: alive })).rejects.toThrow('PUBLISHED');
});
