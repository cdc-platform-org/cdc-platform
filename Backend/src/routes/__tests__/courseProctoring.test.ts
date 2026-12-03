import 'express-async-errors';
import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { createFixture } from '../../test/courseProctoringFixture';
import courseProctoringRoutes from '../courseProctoring';
import adminCourseProctoringRoutes from '../admin/adminCourseProctoring';
import { assertLessonNotPaused, PROCTORING_PAUSED_CODE } from '../../services/courseProctoring';
import { buildTutorSystemPrompt, LessonContext } from '../../services/courseMentorAgent/prompts/tutorPrompts';

type TestUser = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/course-proctoring', courseProctoringRoutes);
  app.use('/api/admin/course-proctoring', adminCourseProctoringRoutes);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Server error' });
  };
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

const violation = (courseId: string, lessonId: string, eventType = 'TAB_HIDDEN') => ({ courseId, context: 'LESSON', lessonId, eventType });

describe('Focus Guard HTTP contract', () => {
  it('needs a login and a valid body', async () => {
    const f = await createFixture();
    expect((await call('GET', `/api/course-proctoring/policy?courseId=${f.course.id}`)).status).toBe(401);
    expect((await call('POST', '/api/course-proctoring/events', { body: violation(f.course.id, f.lesson.id) })).status).toBe(401);
    const token = tokenFor(f.learner);
    expect((await call('POST', '/api/course-proctoring/events', { token, body: { courseId: f.course.id, context: 'LESSON', eventType: 'TAB_HIDDEN' } })).status).toBe(400); // no lessonId
    expect((await call('POST', '/api/course-proctoring/events', { token, body: { courseId: f.course.id, context: 'LESSON', lessonId: f.lesson.id, eventType: 'LIMIT_REACHED' } })).status).toBe(400); // server-only
    expect((await call('POST', '/api/course-proctoring/events', { token, body: { courseId: f.course.id, context: 'LESSON', lessonId: f.lesson.id, eventType: 'NOPE' } })).status).toBe(400);
  });

  it('shows the guard to an enrolled learner of an AI-agent course, by catalog id or mentor course id', async () => {
    const f = await createFixture();
    const token = tokenFor(f.learner);
    const byCatalog = await call('GET', `/api/course-proctoring/policy?courseId=${f.course.id}`, { token });
    expect(byCatalog.status).toBe(200);
    expect(byCatalog.body.data).toMatchObject({ enabled: true, courseId: f.course.id, maxWarnings: 3, warnings: 0, rulesAccepted: false, paused: false });
    const byMentor = await call('GET', `/api/course-proctoring/policy?courseId=${f.mentorCourse.id}`, { token });
    expect(byMentor.body.data).toMatchObject({ enabled: true, courseId: f.course.id });
  });

  it('records the accepted rules once', async () => {
    const f = await createFixture();
    const token = tokenFor(f.learner);
    const body = { courseId: f.course.id, context: 'LESSON', eventType: 'RULES_ACCEPTED' };
    expect((await call('POST', '/api/course-proctoring/events', { token, body })).body.data.rulesAccepted).toBe(true);
    await call('POST', '/api/course-proctoring/events', { token, body });
    expect(await prisma.courseProctoringEvent.count({ where: { userId: f.learner.id, courseId: f.course.id, eventType: 'RULES_ACCEPTED' } })).toBe(1);
    expect((await call('GET', `/api/course-proctoring/policy?courseId=${f.course.id}`, { token })).body.data.rulesAccepted).toBe(true);
  });

  it('never guards a live workshop, whatever the column default says', async () => {
    const f = await createFixture();
    const token = tokenFor(f.learner);
    await prisma.courseEnrollment.create({ data: { userId: f.learner.id, courseId: f.live.id } });
    expect((await call('GET', `/api/course-proctoring/policy?courseId=${f.live.id}`, { token })).body.data).toEqual({ enabled: false });
    const res = await call('POST', '/api/course-proctoring/events', { token, body: { courseId: f.live.id, context: 'EXAM', eventType: 'TAB_HIDDEN' } });
    expect(res.body.data).toEqual({ enabled: false });
    expect(await prisma.courseProctoringEvent.count({ where: { courseId: f.live.id } })).toBe(0);
  });

  it('refuses a learner who is not enrolled and a lesson of another course', async () => {
    const f = await createFixture();
    const outsider = await createUser();
    expect((await call('GET', `/api/course-proctoring/policy?courseId=${f.course.id}`, { token: tokenFor(outsider) })).status).toBe(403);
    expect((await call('POST', '/api/course-proctoring/events', { token: tokenFor(outsider), body: violation(f.course.id, f.lesson.id) })).status).toBe(403);
    const other = await createFixture();
    const wrongLesson = await call('POST', '/api/course-proctoring/events', { token: tokenFor(f.learner), body: violation(f.course.id, other.lesson.id) });
    expect(wrongLesson.status).toBe(404);
  });

  it('does not log or pause an admin who previews the course', async () => {
    const f = await createFixture();
    const admin = await createUser({ adminRole: 'SUPER_ADMIN' });
    const res = await call('POST', '/api/course-proctoring/events', { token: tokenFor(admin), body: violation(f.course.id, f.lesson.id) });
    expect(res.body.data).toEqual({ enabled: false });
    expect(await prisma.courseProctoringEvent.count({ where: { userId: admin.id } })).toBe(0);
  });

  it('counts warnings, ignores a repeat within the same moment, then pauses at the limit and stops AI actions', async () => {
    const f = await createFixture(3);
    const token = tokenFor(f.learner);
    const post = (eventType: string) => call('POST', '/api/course-proctoring/events', { token, body: violation(f.course.id, f.lesson.id, eventType) });
    // Space the same type out in the log so the 1.5 s repeat guard does not swallow it.
    const backdate = () => prisma.courseProctoringEvent.updateMany({ where: { userId: f.learner.id, courseId: f.course.id }, data: { occurredAt: new Date(Date.now() - 60_000) } });

    const first = await post('TAB_HIDDEN');
    expect(first.body.data).toMatchObject({ warnings: 1, maxWarnings: 3, paused: false });
    const repeat = await post('TAB_HIDDEN'); // blur + visibilitychange of one tab switch
    expect(repeat.body.data.warnings).toBe(1);
    expect(await prisma.courseProctoringEvent.count({ where: { userId: f.learner.id, courseId: f.course.id } })).toBe(1);
    await backdate();

    expect((await post('PASTE_ATTEMPT')).body.data.warnings).toBe(2);
    await backdate();
    const limit = await post('COPY_ATTEMPT');
    expect(limit.body.data).toMatchObject({ warnings: 0, paused: true, flagged: 1, limitReached: true });
    expect(await prisma.courseProctoringEvent.count({ where: { userId: f.learner.id, courseId: f.course.id, eventType: 'LIMIT_REACHED' } })).toBe(1);

    // While paused nothing more is written and the AI lesson endpoints refuse.
    const rows = await prisma.courseProctoringEvent.count({ where: { userId: f.learner.id, courseId: f.course.id } });
    expect((await post('SCREENSHOT_KEY')).body.data.paused).toBe(true);
    expect(await prisma.courseProctoringEvent.count({ where: { userId: f.learner.id, courseId: f.course.id } })).toBe(rows);
    await expect(assertLessonNotPaused(f.learner.id, f.mentorCourse.id, f.lesson.id)).rejects.toMatchObject({ status: 423, code: PROCTORING_PAUSED_CODE });

    // Another learner of the same course is not affected.
    const other = await createUser();
    await prisma.courseEnrollment.create({ data: { userId: other.id, courseId: f.course.id } });
    await expect(assertLessonNotPaused(other.id, f.mentorCourse.id, f.lesson.id)).resolves.toBeUndefined();

    // After the pause window the lesson opens again with a fresh count, and the flag stays on record.
    await prisma.courseProctoringEvent.updateMany({ where: { userId: f.learner.id, courseId: f.course.id }, data: { occurredAt: new Date(Date.now() - 11 * 60_000) } });
    await expect(assertLessonNotPaused(f.learner.id, f.mentorCourse.id, f.lesson.id)).resolves.toBeUndefined();
    expect((await call('GET', `/api/course-proctoring/policy?courseId=${f.course.id}&lessonId=${f.lesson.id}`, { token })).body.data).toMatchObject({ paused: false, warnings: 0, flagged: 1 });
  });

  it('flags an exam at the limit without pausing it', async () => {
    const f = await createFixture(1);
    const token = tokenFor(f.learner);
    const res = await call('POST', '/api/course-proctoring/events', { token, body: { courseId: f.course.id, context: 'EXAM', eventType: 'TAB_HIDDEN' } });
    expect(res.body.data).toMatchObject({ context: 'EXAM', paused: false, flagged: 1, limitReached: true });
  });

  it('lets only admins read the summary, with names and the lesson title', async () => {
    const f = await createFixture(3);
    await call('POST', '/api/course-proctoring/events', { token: tokenFor(f.learner), body: violation(f.course.id, f.lesson.id, 'WINDOW_BLUR') });
    const path = `/api/admin/course-proctoring/${f.course.id}/summary`;
    expect((await call('GET', path)).status).toBe(401);
    expect((await call('GET', path, { token: tokenFor(f.learner) })).status).toBe(403);
    const admin = await createUser({ adminRole: 'SUPER_ADMIN' });
    const res = await call('GET', path, { token: tokenFor(admin) });
    expect(res.status).toBe(200);
    expect(res.body.data.totals).toMatchObject({ learnersWithWarnings: 1, warnings: 1, flaggedLearners: 0 });
    expect(res.body.data.learners[0]).toMatchObject({ userId: f.learner.id, email: f.learner.email, warnings: 1 });
    expect(res.body.data.recent[0]).toMatchObject({ eventType: 'WINDOW_BLUR', lessonTitle: 'Lesson 1' });
    expect((await call('GET', '/api/admin/course-proctoring/does-not-exist/summary', { token: tokenFor(admin) })).status).toBe(404);
  });
});

describe('tutor prompt', () => {
  const ctx: LessonContext = {
    courseTitle: 'T', audience: 'a', goals: 'g', teacherInstructions: null, lessonNumber: 1, lessonCount: 2, kind: 'LEARN', title: 'L', summary: 's', objectives: ['o'], topics: ['t'],
    flow: [], realWorldExample: '', practiceIdeas: [], homework: { description: '', deliverable: '' }, sources: [], studentStruggles: [], taskTypes: [], locale: 'ka',
    agent: { targetLanguage: 'en', knowledgeBlock: 'k', languageRule: 'r', extra: null },
  };

  it('has the teacher introduce the rules only for a guarded course', () => {
    expect(buildTutorSystemPrompt(ctx)).not.toContain('ACADEMIC INTEGRITY');
    const guarded = buildTutorSystemPrompt({ ...ctx, agent: { ...ctx.agent!, proctoring: { maxWarnings: 3 } } });
    expect(guarded).toContain('ACADEMIC INTEGRITY');
    expect(guarded).toContain('after 3 warnings');
    expect(guarded).toContain('FIRST message only');
    expect(guarded).toContain('never accuse');
  });
});
