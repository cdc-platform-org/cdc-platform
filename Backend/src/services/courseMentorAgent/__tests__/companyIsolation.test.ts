// Tenant isolation of a company's course (MentorCourse.organizationId, companyCourse.ts), against the test database: two companies
// and an ordinary course side by side. Every rule is checked twice - that the company's course is protected, and that the same step
// still works for the ordinary course - so a test cannot pass because nothing happened at all.
// The teachers are CDC staff on purpose: their uploads are the ones that always reach the shared knowledge base.
// No AI provider is called: callTextModel is faked, and what it does with `azureOnly` is covered by ai/__tests__/aiAgentAzureOnly.test.ts.
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { prisma } from '../../../lib/prisma';
import { createCourse, createUser } from '../../../test/factories';
import { callTextModel } from '../../ai/aiAgentService';
import { sourceFolderSlug } from '../../aiaRagIngestion/policy';
import { queueMentorDocumentSync } from '../../aiaRagIngestion/sources';
import { assertLinkableMentorCourse } from '../../materialRights/library';
import { grantSharing } from '../../materialRights/sharing';
import { isCompanyCourse } from '../companyCourse';
import { assertTeacherOwnsCourse } from '../courseService';
import { runCoursePlanning } from '../curriculumPlanner';
import { ingestText, processDocument } from '../documentIngestion';
import { joinCourseByCode } from '../enrollmentService';
import { jsonWithModel } from '../mentorModels';
import { searchCourseChunks } from '../retrieval';
import { submitTask } from '../taskService';

jest.mock('../../ai/aiAgentService', () => ({ ...jest.requireActual('../../ai/aiAgentService'), callTextModel: jest.fn() }));
jest.mock('../embeddings', () => ({ isEmbeddingConfigured: () => false, embedTexts: async () => [] }));
jest.mock('../../storage', () => ({ ...jest.requireActual('../../storage'), uploadToSpace: async () => ({ url: 'test://not-stored' }) }));

const textModel = jest.mocked(callTextModel);
/** The `azureOnly` flag of every model call made so far. */
const azureFlags = () => textModel.mock.calls.map((call) => call[3]?.azureOnly);

const RUN = randomUUID().slice(0, 8); // every text is unique to this run, so an earlier run's rows never count as duplicates
const ORG_A = `org-a-${RUN}`;
const ORG_B = `org-b-${RUN}`;
const users: string[] = [];
const courses: string[] = [];
const catalogCourses: string[] = [];
const documents: string[] = [];
let teacherA = '';
let teacherB = '';
let student = '';
let companyA = '';
let companyB = '';
let ordinary = '';

/** About 80 words of real prose: long enough for the knowledge base's usefulness filter (MIN_WORDS = 60). */
const manual = (codeword: string) =>
  `Returns procedure ${codeword} ${RUN}. The shop assistant greets the customer, asks for the receipt and checks the date of the purchase before anything else.\n\nIf the product was bought less than fourteen days ago and the packaging is complete, the assistant opens the returns screen and scans the barcode. The ${codeword} approval code is entered only by the shift manager, never by the assistant.\n\nAfterwards the money goes back to the same card. The product is placed on the inspection shelf, and the form is signed by both people and kept in the folder of the day.`;

async function mentorCourse(teacherId: string, organizationId: string | null) {
  const course = await prisma.mentorCourse.create({
    data: {
      teacherId, organizationId, title: `Returns ${RUN}`, audience: 'shop assistants', goals: 'handle a return', status: 'ACTIVE',
      startDate: new Date('2027-01-04'), endDate: new Date('2027-01-31'), weekdays: [1, 3], minutesPerLesson: 45, joinCode: `C${randomUUID().replace(/-/g, '').slice(0, 11).toUpperCase()}`,
    },
  });
  courses.push(course.id);
  return course;
}
async function emptyDocument(courseId: string, filename: string): Promise<string> {
  const doc = await prisma.mentorSourceDocument.create({ data: { courseId, filename, mimeType: 'text/plain', sizeBytes: 1, status: 'PROCESSING' }, select: { id: true } });
  documents.push(doc.id);
  return doc.id;
}
async function addText(courseId: string, codeword: string): Promise<string> {
  const id = await emptyDocument(courseId, `${codeword}.txt`);
  await processDocument(id, courseId, { kind: 'text', text: manual(codeword) });
  return id;
}
const sharedCopies = (documentId: string) => prisma.cdcKnowledgeDocument.count({ where: { originDocumentId: documentId } });
async function waitFor(done: () => Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await done()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}

beforeAll(async () => {
  teacherA = (await createUser({ role: 'SuperAdmin', adminRole: 'SUPER_ADMIN' })).id;
  teacherB = (await createUser({ role: 'SuperAdmin', adminRole: 'SUPER_ADMIN' })).id;
  student = (await createUser({ role: 'Student' })).id;
  users.push(teacherA, teacherB, student);
  companyA = (await mentorCourse(teacherA, ORG_A)).id;
  companyB = (await mentorCourse(teacherB, ORG_B)).id;
  ordinary = (await mentorCourse(teacherA, null)).id;
});
beforeEach(() => {
  textModel.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { originDocumentId: { in: documents } } });
  await prisma.materialConsent.deleteMany({ where: { userId: { in: users } } });
  await prisma.course.deleteMany({ where: { id: { in: catalogCourses } } });
  await prisma.mentorCourse.deleteMany({ where: { id: { in: courses } } });
  await prisma.knowledgeFolder.deleteMany({ where: { slug: { in: courses.map((id) => sourceFolderSlug('course-mentor', id)) } } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.mentorAiUsage.deleteMany({ where: { userId: { in: users } } });
  await prisma.mentorUsageDay.deleteMany({ where: { studentId: { in: users } } });
  await prisma.mentorTeacherUsage.deleteMany({ where: { teacherId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

describe('isCompanyCourse', () => {
  it('is true with an organization, false without, and true for a course that is gone (the strict rule when in doubt)', async () => {
    await expect(isCompanyCourse(companyA)).resolves.toBe(true);
    await expect(isCompanyCourse(ordinary)).resolves.toBe(false);
    await expect(isCompanyCourse(randomUUID())).resolves.toBe(true);
  });
});

describe("the shared knowledge base never gets a company's material", () => {
  it('uploading: the ordinary course is copied for review, the company course is not', async () => {
    const secret = await ingestText(companyA, 'Returns A', manual('uploadalpha'));
    documents.push(secret.id);
    await waitFor(async () => (await prisma.mentorSourceDocument.findUnique({ where: { id: secret.id } }))?.status === 'READY', 'the company document');
    // Uploaded after it: once this copy exists, the company's own (earlier) sync has had its chance too.
    const open = await ingestText(ordinary, 'Returns', manual('uploadopen'));
    documents.push(open.id);
    await waitFor(async () => (await sharedCopies(open.id)) > 0, 'the ordinary copy');
    expect(await sharedCopies(secret.id)).toBe(0);
  });

  it('the sync itself refuses, whoever calls it', async () => {
    const input = (documentId: string, mentorCourseId: string, codeword: string) => ({ documentId, mentorCourseId, kind: 'text' as const, title: codeword, text: manual(codeword) });
    const secret = await emptyDocument(companyB, 'secret.txt');
    const open = await emptyDocument(ordinary, 'open.txt');
    await expect(queueMentorDocumentSync(input(secret, companyB, 'syncbeta'))).resolves.toBeNull();
    await expect(queueMentorDocumentSync(input(open, ordinary, 'syncopen'))).resolves.toMatchObject({ status: 'created' });
    expect(await sharedCopies(secret)).toBe(0);
  });

  it('a sharing consent of one uploader does not share it either', async () => {
    const secret = await addText(companyA, 'consentalpha');
    const open = await addText(ordinary, 'consentopen');
    await grantSharing({ userId: teacherA, courseId: companyA, documentId: secret, locale: 'ka' });
    await grantSharing({ userId: teacherA, courseId: ordinary, documentId: open, locale: 'ka' });
    expect(await sharedCopies(secret)).toBe(0);
    expect(await sharedCopies(open)).toBeGreaterThan(0);
  });
});

describe('company A and company B do not see each other', () => {
  it("a search in A's course never returns B's text", async () => {
    await addText(companyA, 'zebraquartz');
    await addText(companyB, 'mangofalcon');
    const text = async (courseId: string, query: string) => (await searchCourseChunks(courseId, query, { limit: 50 })).map((c) => c.content).join('\n');
    expect(await text(companyB, 'mangofalcon approval code')).toContain('mangofalcon');
    const fromA = await text(companyA, 'mangofalcon approval code');
    expect(fromA).toContain('zebraquartz'); // "approval code" matches A's own manual
    expect(fromA).not.toContain('mangofalcon');
  });

  it("A's teacher cannot open B's course", async () => {
    await expect(assertTeacherOwnsCourse(teacherA, companyA)).resolves.toMatchObject({ id: companyA });
    await expect(assertTeacherOwnsCourse(teacherA, companyB)).rejects.toMatchObject({ status: 404 });
  });

  it('a class code opens an ordinary course only; a company course answers like an unknown code', async () => {
    const code = async (id: string) => (await prisma.mentorCourse.findUniqueOrThrow({ where: { id }, select: { joinCode: true } })).joinCode;
    await expect(joinCourseByCode(student, await code(ordinary))).resolves.toMatchObject({ courseId: ordinary });
    await expect(joinCourseByCode(student, await code(companyA))).rejects.toMatchObject({ status: 404, code: 'BAD_CODE' });
    expect(await prisma.mentorEnrollment.count({ where: { courseId: companyA } })).toBe(0);
  });

  it("a company's course can never teach a public catalog course", async () => {
    const catalog = await createCourse({ instructorId: teacherA });
    catalogCourses.push(catalog.id);
    await expect(assertLinkableMentorCourse(companyA, catalog.id)).rejects.toMatchObject({ status: 409 });
    await expect(assertLinkableMentorCourse(ordinary, catalog.id)).resolves.toBeUndefined();
  });
});

describe("a company's text stays on Azure (azureOnly on every model call)", () => {
  it('JSON tasks: question banks, practice, grading, evaluations, teacher summaries', async () => {
    textModel.mockResolvedValue('{"ok":true}');
    const schema = z.object({ ok: z.boolean() });
    await jsonWithModel('main', 'p', schema, 100, { userId: teacherA, kind: 'TASK', courseId: companyA });
    await jsonWithModel('main', 'p', schema, 100, { userId: teacherA, kind: 'TASK', courseId: ordinary });
    expect(azureFlags()).toEqual([true, false]);
  });

  it('OCR of an uploaded image', async () => {
    textModel.mockResolvedValue(JSON.stringify({ text: manual('scan') }));
    for (const courseId of [companyA, ordinary]) {
      const id = await emptyDocument(courseId, 'scan.png');
      await processDocument(id, courseId, { kind: 'file', buffer: Buffer.from([1, 2, 3]), originalname: 'scan.png', mimetype: 'image/png' });
      await expect(prisma.mentorSourceDocument.findUnique({ where: { id }, select: { status: true } })).resolves.toEqual({ status: 'READY' });
    }
    expect(azureFlags()).toEqual([true, false]);
  });

  it('planning a course: with Azure down the plan fails, it does not go elsewhere', async () => {
    textModel.mockRejectedValue(new Error('Azure is down'));
    const course = await mentorCourse(teacherA, ORG_A);
    await runCoursePlanning(course.id);
    expect(azureFlags()).toEqual([true, true]); // callJson tries twice
    await expect(prisma.mentorCourse.findUnique({ where: { id: course.id }, select: { status: true } })).resolves.toEqual({ status: 'PLAN_FAILED' });
  });

  it('planning, second step: the lessons of a module are written on Azure too', async () => {
    const draft = JSON.stringify({ courseSummary: 'Returns', modules: [{ title: 'Returns', summary: 'How a return is handled', weight: 1 }] });
    for (const organizationId of [ORG_A, null]) {
      textModel.mockReset();
      textModel.mockResolvedValueOnce(draft).mockRejectedValue(new Error('Azure is down'));
      const course = await mentorCourse(teacherA, organizationId);
      await runCoursePlanning(course.id);
      expect(textModel.mock.calls.length).toBeGreaterThanOrEqual(3); // the outline, then the lessons (tried twice)
      expect(new Set(azureFlags())).toEqual(new Set([organizationId !== null]));
    }
  });

  it("grading an employee's photo", async () => {
    textModel.mockResolvedValue('{"score":80,"feedback":"Good.","strengths":[],"mistakes":[]}');
    for (const organizationId of [ORG_A, null]) {
      const course = await mentorCourse(teacherA, organizationId);
      const mod = await prisma.mentorModule.create({ data: { courseId: course.id, position: 1, title: 'M1', summary: 's', weight: 1 } });
      const lesson = await prisma.mentorLesson.create({ data: { courseId: course.id, moduleId: mod.id, position: 1, date: new Date('2026-12-01'), title: 'Returns', objectives: ['o'], topics: ['returns'], plan: {}, sourceChunkIds: [] } });
      const enrollment = await prisma.mentorEnrollment.create({ data: { courseId: course.id, studentId: student } });
      const session = await prisma.mentorLessonSession.create({ data: { enrollmentId: enrollment.id, lessonId: lesson.id } });
      const task = await prisma.mentorTask.create({ data: { sessionId: session.id, type: 'PRACTICAL', topic: 'returns', content: { title: 'Fill in the form', instructions: 'Send a photo' }, answerKey: { modelAnswer: 'a filled form', rubric: ['signed'] } } });
      const graded = await submitTask(student, task.id, { file: { buffer: Buffer.from([1, 2, 3]), mimetype: 'image/png', originalname: 'form.png' } });
      expect(graded.score).toBe(80);
    }
    expect(azureFlags()).toEqual([true, false]);
  });
});
