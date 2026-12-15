// Admin lesson generation: who may start it, what the body accepts, that text formats are saved per language,
// that a second run skips them, and that learners never receive them. Real routes and database; the AI is mocked.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createCourse, createUser } from '../../test/factories';
import courseRoutes from '../courses';
import { errorHandler } from '../../middleware/errorHandler';

jest.mock('../../services/ai/aiAgentService', () => ({
  ...jest.requireActual('../../services/ai/aiAgentService'),
  callTextModel: jest.fn(async () => JSON.stringify({
    slides: [{ title: 'One', bullets: ['a'] }, { title: 'Two', bullets: ['b'] }],
    quiz: [
      { kind: 'choice', question: 'Q?', options: ['x', 'y'], answerIndex: 1, explanation: 'why' },
      { kind: 'short', question: 'Why?', answer: 'because', explanation: 'why' },
    ],
    // writing is valid; roleplay has no items, so it must be reported and not saved.
    assignments: [
      { type: 'writing', title: 'Email', instructions: 'Write it', items: ['ask'], successCriteria: ['short'] },
      { type: 'roleplay', title: 'Talk', instructions: 'Say it', items: [], successCriteria: ['calm'] },
    ],
  })),
}));

jest.mock('../../services/integrations/bunnyStreamService', () => ({
  ...jest.requireActual('../../services/integrations/bunnyStreamService'),
  isBunnyConfigured: () => true,
}));
// The first render stands in for an admin uploading a recording to the second lesson while the batch runs.
const mockRender = jest.fn();
jest.mock('../../services/learning/courseVideoGeneratorService', () => ({
  generateAndUploadSingleLessonVideo: (...args: unknown[]) => mockRender(...args),
}));

type User = Awaited<ReturnType<typeof createUser>>;
const users: string[] = [];
const courses: string[] = [];
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/courses', courseRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.courseEnrollment.deleteMany({ where: { userId: { in: users } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

async function person(data: Parameters<typeof createUser>[0]): Promise<User> {
  const u = await createUser(data);
  users.push(u.id);
  return u;
}
const auth = (u: User) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}` });
const post = (u: User | null, path: string, body: unknown) => fetch(`${base}/api/courses${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(u ? auth(u) : {}) }, body: JSON.stringify(body) });
const get = (u: User, path: string) => fetch(`${base}/api/courses${path}`, { headers: auth(u) });

async function oneLessonCourse() {
  const course = await createCourse({});
  courses.push(course.id);
  const section = await prisma.courseSection.create({ data: { courseId: course.id, title: 'Section', order: 0 } });
  const lesson = await prisma.lesson.create({ data: { sectionId: section.id, title: 'Investor pitch', order: 0 } });
  return { course, lesson };
}

async function finished(admin: User, courseId: string) {
  for (let i = 0; i < 100; i++) {
    const { data } = (await (await get(admin, `/${courseId}/generation-status`)).json()) as any;
    if (!data.running) return data;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('generation did not finish');
}

it('refuses anonymous and non-admin callers and unknown formats', async () => {
  const { course, lesson } = await oneLessonCourse();
  const student = await person({ role: 'Student' });
  const admin = await person({ role: 'Student', adminRole: 'SUPER_ADMIN' });

  expect((await post(null, `/lessons/${lesson.id}/generate-video`, {})).status).toBe(401);
  expect((await post(student, `/${course.id}/generate-videos`, {})).status).toBe(403);
  expect((await post(admin, `/lessons/${lesson.id}/generate-video`, { formats: ['podcast'] })).status).toBe(400);
  expect((await post(admin, `/${course.id}/generate-videos`, { formats: [] })).status).toBe(400);
});

it('saves the valid formats, reports the invalid one, skips what exists and hides it from learners', async () => {
  const { course, lesson } = await oneLessonCourse();
  const admin = await person({ role: 'Student', adminRole: 'SUPER_ADMIN' });

  const started = await post(admin, `/${course.id}/generate-videos`, { language: 'en', lessonFormats: { [lesson.id]: ['slides', 'practice', 'quiz'] }, lessonAssignmentTypes: { [lesson.id]: ['writing', 'roleplay'] } });
  expect(started.status).toBe(202);
  const status = await finished(admin, course.id);
  expect(status).toMatchObject({ total: 1, done: 1 });
  expect(status.failed.map((f: any) => f.format)).toEqual(['practice']);

  const saved = (await prisma.lesson.findUnique({ where: { id: lesson.id } }))!.generatedContent as any;
  expect(Object.keys(saved.en).sort()).toEqual(['assignments', 'quiz', 'slides']);
  expect(saved.en.quiz).toHaveLength(2);
  expect(saved.en.assignments.map((a: any) => a.type)).toEqual(['writing']);

  const again = (await (await post(admin, `/${course.id}/generate-videos`, { language: 'en', formats: ['slides'] })).json()) as any;
  expect(again.data.queuedLessons).toBe(0);
  const done = (await (await post(admin, `/${course.id}/generate-videos`, { language: 'en', formats: ['quiz', 'practice'], assignmentTypes: ['writing'] })).json()) as any;
  expect(done.data.queuedLessons).toBe(0);
  // The syllabus would pick other types for "Investor pitch", but an automatic run leaves the stored choice alone.
  const automatic = (await (await post(admin, `/${course.id}/generate-videos`, { language: 'en', formats: ['practice'] })).json()) as any;
  expect(automatic.data.queuedLessons).toBe(0);
  expect((await post(admin, `/${course.id}/generate-videos`, { assignmentTypes: ['dance'] })).status).toBe(400);

  const student = await person({ role: 'Student' });
  await prisma.courseEnrollment.create({ data: { userId: student.id, courseId: course.id } as any });
  const curriculum = await get(student, `/${course.id}/curriculum`);
  expect(curriculum.status).toBe(200);
  const body = await curriculum.text();
  expect(body).not.toContain('generatedContent');
  expect(body).not.toContain('answerIndex');
});

it('never replaces a video that appeared after the batch was queued', async () => {
  const { course, lesson } = await oneLessonCourse();
  const second = await prisma.lesson.create({ data: { sectionId: lesson.sectionId, title: 'Second', order: 1 } });
  const admin = await person({ role: 'Student', adminRole: 'SUPER_ADMIN' });
  mockRender.mockImplementation(async () => {
    await prisma.lesson.update({ where: { id: second.id }, data: { bunnyVideoId: 'uploaded-by-hand' } });
  });

  expect((await post(admin, `/${course.id}/generate-videos`, { language: 'ka' })).status).toBe(202);
  expect(await finished(admin, course.id)).toMatchObject({ total: 2, done: 2, failed: [] });
  expect(mockRender.mock.calls.map((c) => c[0])).toEqual([lesson.id]);
});

it('gives learners the videos of both languages, and an English run adds beside a Georgian video', async () => {
  const { course, lesson } = await oneLessonCourse();
  await prisma.lesson.update({ where: { id: lesson.id }, data: { bunnyVideoId: 'ka-video', isFreePreview: true } });
  const admin = await person({ role: 'Student', adminRole: 'SUPER_ADMIN' });
  mockRender.mockReset();
  expect((await post(admin, `/${course.id}/generate-videos`, { language: 'en' })).status).toBe(202);
  await finished(admin, course.id);
  expect(mockRender).toHaveBeenCalledTimes(1);

  await prisma.lesson.update({ where: { id: lesson.id }, data: { generatedContent: { en: { videoId: 'en-video', quiz: [{ answerIndex: 1 }] } } } });
  const student = await person({ role: 'Student' });
  await prisma.courseEnrollment.create({ data: { userId: student.id, courseId: course.id } as any });
  const body = await (await get(student, `/${course.id}/curriculum`)).text();
  const videos = JSON.parse(body).data[0].lessons[0].videos;
  expect(videos.ka).toContain('ka-video');
  expect(videos.en).toContain('en-video');
  expect(body).not.toContain('answerIndex');

  const syllabus = await fetch(`${base}/api/courses/${course.id}/syllabus`);
  expect(syllabus.status).toBe(200);
  const preview = await syllabus.text();
  expect(preview).toContain('en-video');
  expect(preview).not.toContain('answerIndex');
  expect(preview).not.toContain('generatedContent');
});
