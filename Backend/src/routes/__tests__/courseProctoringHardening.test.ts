/**
 * Focus Guard - the properties that a first version got wrong or never tested: the newest event always counts however
 * long the log is, two reports at once write one LIMIT_REACHED, an exam retake starts clean, right clicks cannot flood the
 * table, and the pause really stops every AI lesson action (start, message, tasks, answer, finish).
 */
import 'express-async-errors';
import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';

jest.mock('../../services/courseMentorAgent/mentorModels', () => ({
  ...jest.requireActual('../../services/courseMentorAgent/mentorModels'),
  chatWithMini: jest.fn(async () => 'a mocked mentor reply'),
  chatWithMain: jest.fn(async () => 'a mocked mentor reply'),
}));

import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { createFixture } from '../../test/courseProctoringFixture';
import courseProctoringRoutes from '../courseProctoring';
import adminCourseProctoringRoutes from '../admin/adminCourseProctoring';
import { assertLessonNotPaused, PROCTORING_PAUSED_CODE } from '../../services/courseProctoring';
import { chatWithMini } from '../../services/courseMentorAgent/mentorModels';
import { sendStudentMessage, finishLessonSession, startLessonSession } from '../../services/courseMentorAgent/lessonRunner';
import { generateTasks, submitTask } from '../../services/courseMentorAgent/taskService';

type TestUser = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/course-proctoring', courseProctoringRoutes);
  app.use('/api/admin/course-proctoring', adminCourseProctoringRoutes);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => { res.status(error.status || 500).json({ message: error.status ? error.message : 'Server error' }); };
  app.use(errors);
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

const tokenFor = (user: TestUser) => jwt.sign({ userId: user.id, email: user.email, role: user.role }, JWT_SECRET);

async function call(method: 'GET' | 'POST', path: string, opts: { token?: string; body?: unknown } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
  return { status: response.status, body: (await response.json().catch(() => null)) as any };
}

const ago = (ms: number) => new Date(Date.now() - ms);
const lessonEvent = (f: Awaited<ReturnType<typeof createFixture>>, eventType: string) => ({ courseId: f.course.id, context: 'LESSON', lessonId: f.lesson.id, eventType });
const rows = (f: Awaited<ReturnType<typeof createFixture>>, where: object = {}) => prisma.courseProctoringEvent.count({ where: { userId: f.learner.id, courseId: f.course.id, ...where } });

describe('the log can grow without breaking the guard', () => {
  it('still counts the newest event after thousands of old right clicks', async () => {
    const f = await createFixture();
    await prisma.courseProctoringEvent.createMany({
      data: Array.from({ length: 2500 }, () => ({ userId: f.learner.id, courseId: f.course.id, lessonId: f.lesson.id, context: 'LESSON' as const, eventType: 'CONTEXT_MENU' as const, occurredAt: ago(3_600_000) })),
    });
    const res = await call('POST', '/api/course-proctoring/events', { token: tokenFor(f.learner), body: lessonEvent(f, 'TAB_HIDDEN') });
    expect(res.body.data).toMatchObject({ warnings: 1, paused: false });
  });

  it('stops storing right clicks after the cap, so a script cannot fill the table with them', async () => {
    const f = await createFixture();
    await prisma.courseProctoringEvent.createMany({
      data: Array.from({ length: 50 }, () => ({ userId: f.learner.id, courseId: f.course.id, lessonId: f.lesson.id, context: 'LESSON' as const, eventType: 'CONTEXT_MENU' as const, occurredAt: ago(3_600_000) })),
    });
    await call('POST', '/api/course-proctoring/events', { token: tokenFor(f.learner), body: lessonEvent(f, 'CONTEXT_MENU') });
    expect(await rows(f, { eventType: 'CONTEXT_MENU' })).toBe(50);
  });

  it('keeps right clicks out of the admin "latest events" list', async () => {
    const f = await createFixture();
    await call('POST', '/api/course-proctoring/events', { token: tokenFor(f.learner), body: lessonEvent(f, 'CONTEXT_MENU') });
    expect(await rows(f, { eventType: 'CONTEXT_MENU' })).toBe(1);
    const admin = await createUser({ adminRole: 'SUPER_ADMIN' });
    const summary = await call('GET', `/api/admin/course-proctoring/${f.course.id}/summary`, { token: tokenFor(admin) });
    expect(summary.body.data.recent).toEqual([]);
  });

  it('rate-limits a loop of policy requests per learner', async () => {
    const f = await createFixture();
    const token = tokenFor(f.learner);
    let limited = 0;
    for (let i = 0; i < 125; i += 1) {
      if ((await call('GET', `/api/course-proctoring/policy?courseId=${f.course.id}`, { token })).status === 429) limited += 1;
    }
    expect(limited).toBeGreaterThan(0);
  });
});

describe('two reports at once', () => {
  it('write exactly one LIMIT_REACHED and nothing during the pause', async () => {
    const f = await createFixture(3);
    await prisma.courseProctoringEvent.createMany({
      data: (['COPY_ATTEMPT', 'PASTE_ATTEMPT'] as const).map((eventType) => ({ userId: f.learner.id, courseId: f.course.id, lessonId: f.lesson.id, context: 'LESSON' as const, eventType, occurredAt: ago(60_000) })),
    });
    const token = tokenFor(f.learner);
    const [a, b] = await Promise.all([
      call('POST', '/api/course-proctoring/events', { token, body: lessonEvent(f, 'TAB_HIDDEN') }),
      call('POST', '/api/course-proctoring/events', { token, body: lessonEvent(f, 'SCREENSHOT_KEY') }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await rows(f, { eventType: 'LIMIT_REACHED' })).toBe(1);
    expect(await rows(f, { eventType: { in: ['TAB_HIDDEN', 'SCREENSHOT_KEY'] } })).toBe(1); // the second one arrived during the pause
    const state = (await call('GET', `/api/course-proctoring/policy?courseId=${f.course.id}&lessonId=${f.lesson.id}`, { token })).body.data;
    expect(state).toMatchObject({ flagged: 1, paused: true, warnings: 0 });
    expect(state.remainingMs).toBeGreaterThan(9 * 60_000);
  });
});

describe('the exam is scoped to the current attempt', () => {
  it('starts a retake clean: the previous attempt\'s warnings and flag do not carry over', async () => {
    const f = await createFixture(2);
    const exam = await prisma.exam.create({ data: { courseId: f.course.id } });
    const token = tokenFor(f.learner);
    const examEvent = (eventType: string) => call('POST', '/api/course-proctoring/events', { token, body: { courseId: f.course.id, context: 'EXAM', eventType } });
    const backdate = () => prisma.courseProctoringEvent.updateMany({ where: { userId: f.learner.id, courseId: f.course.id }, data: { occurredAt: ago(120_000) } });

    await examEvent('TAB_HIDDEN');
    await backdate();
    expect((await examEvent('COPY_ATTEMPT')).body.data).toMatchObject({ flagged: 1, limitReached: true });
    await backdate();

    // Attempt 1 is finished (30 s ago): everything above belongs to it.
    await prisma.examAttempt.create({ data: { userId: f.learner.id, examId: exam.id, score: 40, passed: false, questions: [], completedAt: ago(30_000) } });
    const view = (await call('GET', `/api/course-proctoring/policy?courseId=${f.course.id}&context=EXAM`, { token })).body.data;
    expect(view).toMatchObject({ enabled: true, warnings: 0, flagged: 0, rulesAccepted: false });

    expect((await examEvent('TAB_HIDDEN')).body.data).toMatchObject({ warnings: 1, flagged: 0 });
    // The admin record keeps both attempts.
    expect(await rows(f, { context: 'EXAM', eventType: 'LIMIT_REACHED' })).toBe(1);
  });
});

describe('a paused lesson stops every AI lesson action', () => {
  async function pausedSession() {
    const f = await createFixture(3);
    const enrollment = await prisma.mentorEnrollment.create({ data: { courseId: f.mentorCourse.id, studentId: f.learner.id } });
    const session = await prisma.mentorLessonSession.create({ data: { enrollmentId: enrollment.id, lessonId: f.lesson.id, locale: 'ka' } });
    const task = await prisma.mentorTask.create({
      data: { sessionId: session.id, type: 'QUIZ', content: { title: 'Q', instructions: 'Pick', options: ['a', 'b', 'c', 'd'] }, answerKey: { correctOption: 0 } },
    });
    return { f, session, task };
  }
  const pause = (f: Awaited<ReturnType<typeof createFixture>>, lessonId: string) =>
    prisma.courseProctoringEvent.create({ data: { userId: f.learner.id, courseId: f.course.id, lessonId, context: 'LESSON', eventType: 'LIMIT_REACHED', occurredAt: new Date() } });

  it('refuses the chat message, tasks, an answer and finishing with 423, and never calls the model', async () => {
    const { f, session, task } = await pausedSession();
    await pause(f, f.lesson.id);
    (chatWithMini as jest.Mock).mockClear();
    await expect(sendStudentMessage(f.learner.id, session.id, 'hello')).rejects.toMatchObject({ status: 423, code: PROCTORING_PAUSED_CODE });
    await expect(generateTasks(f.learner.id, session.id, { homework: false })).rejects.toMatchObject({ status: 423, code: PROCTORING_PAUSED_CODE });
    await expect(submitTask(f.learner.id, task.id, { answer: '0' })).rejects.toMatchObject({ status: 423, code: PROCTORING_PAUSED_CODE });
    await expect(finishLessonSession(f.learner.id, session.id)).rejects.toMatchObject({ status: 423, code: PROCTORING_PAUSED_CODE });
    expect(chatWithMini).not.toHaveBeenCalled();
    expect(await prisma.mentorAgentMessage.count({ where: { sessionId: session.id } })).toBe(0);
  });

  it('refuses to open a lesson that was paused before its first open, and creates no session', async () => {
    const { f } = await pausedSession();
    const second = await prisma.mentorLesson.create({
      data: { courseId: f.mentorCourse.id, moduleId: (await prisma.mentorModule.findFirstOrThrow({ where: { courseId: f.mentorCourse.id } })).id, position: 2, date: new Date('2026-12-02'), title: 'Lesson 2', objectives: ['o'], topics: ['t'], plan: {}, sourceChunkIds: [] },
    });
    await prisma.mentorEnrollment.upsert({ where: { courseId_studentId: { courseId: f.mentorCourse.id, studentId: f.learner.id } }, create: { courseId: f.mentorCourse.id, studentId: f.learner.id }, update: {} });
    await pause(f, second.id);
    await expect(startLessonSession(f.learner.id, f.mentorCourse.id, second.id, 'ka')).rejects.toMatchObject({ status: 423 });
    expect(await prisma.mentorLessonSession.count({ where: { lessonId: second.id } })).toBe(0);
  });

  it('lets the same learner chat in another lesson, and everyone else in this one (the pause is per learner and lesson)', async () => {
    const { f, session } = await pausedSession();
    // Not paused: the message goes through to the (mocked) mentor.
    await expect(sendStudentMessage(f.learner.id, session.id, 'hello')).resolves.toMatchObject({ reply: 'a mocked mentor reply' });
    await pause(f, 'some-other-lesson-id');
    await expect(sendStudentMessage(f.learner.id, session.id, 'again')).resolves.toMatchObject({ reply: 'a mocked mentor reply' });
    const other = await createUser();
    await prisma.courseEnrollment.create({ data: { userId: other.id, courseId: f.course.id } });
    await pause(f, f.lesson.id);
    await expect(assertLessonNotPaused(other.id, f.mentorCourse.id, f.lesson.id)).resolves.toBeUndefined();
    await expect(assertLessonNotPaused(f.learner.id, f.mentorCourse.id, f.lesson.id)).rejects.toMatchObject({ status: 423 });
  });

  it('does nothing for an ordinary teacher-made mentor course', async () => {
    const f = await createFixture();
    await prisma.courseAgentConfig.deleteMany({ where: { mentorCourseId: f.mentorCourse.id } });
    await expect(assertLessonNotPaused(f.learner.id, f.mentorCourse.id, f.lesson.id)).resolves.toBeUndefined();
  });
});
