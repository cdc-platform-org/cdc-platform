/**
 * Student-paid AI Course Mentor passes (BASIC 7 GEL / MENTOR 29 GEL): checkout + BOG completion, promo-code free access, seat
 * resolution, tier limits, BASIC shared tasks and grading cap, free-teacher quotas, renewal reminders, refunds.
 * Real test database rows (cdc_platform_test), the BOG gateway and the AI models are mocked.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import paymentsRouter, { applyBogPaymentResult } from '../payments';
import { errorHandler } from '../../middleware/errorHandler';
import { createBogOrder } from '../../services/payments/bogPaymentService';
import { revokeMentorPassPayment } from '../../services/courseMentorAgent/seats/passService';
import { resolveSeat } from '../../services/courseMentorAgent/seats/seatAccess';
import { consumeUsage } from '../../services/courseMentorAgent/usageLimits';
import { sweepMentorPassReminders } from '../../services/courseMentorAgent/seats/passReminders';
import { assertCanCreateCourse, claimPlanRun, enforceCourseLimit, reserveOcrPages, teacherCohortLimit, teacherHasTool } from '../../services/courseMentorAgent/seats/teacherQuota';
import { AI_TOOL_PAYMENT_NOTE } from '../../config/aiToolSubscriptions';
import { joinCourseByCode } from '../../services/courseMentorAgent/enrollmentService';
import { startLessonSession, sendStudentMessage, finishLessonSession } from '../../services/courseMentorAgent/lessonRunner';
import { generateTasks, submitTask } from '../../services/courseMentorAgent/taskService';
import { getMyMastery } from '../../services/courseMentorAgent/reinforcementService';
import { practiceWeakTopic } from '../../services/courseMentorAgent/remedialService';
import { MENTOR_TIER_LIMITS, FREE_TEACHER_LIMITS, TEACHER_COHORT_MAX_STUDENTS } from '../../config/courseMentorPricing';
import { CourseMentorError } from '../../services/courseMentorAgent/types';

jest.mock('../../services/payments/bogPaymentService', () => ({ ...jest.requireActual('../../services/payments/bogPaymentService'), createBogOrder: jest.fn() }));
jest.mock('../../services/integrations/emailService', () => ({ ...jest.requireActual('../../services/integrations/emailService'), sendMentorPassReminderEmail: jest.fn(async () => undefined) }));
const mockMini = jest.fn(async () => 'mentor reply');
const mockJson = jest.fn();
jest.mock('../../services/courseMentorAgent/mentorModels', () => ({
  ...jest.requireActual('../../services/courseMentorAgent/mentorModels'),
  chatWithMini: (...a: unknown[]) => mockMini(...(a as [])),
  chatWithMain: (...a: unknown[]) => mockMini(...(a as [])),
  jsonWithModel: (...a: unknown[]) => mockJson(...a),
}));

const DAY = 86_400_000;
let server: Server;
let base: string;
let ip = 0;
const users: string[] = [];
const courses: string[] = [];

async function user(overrides: Parameters<typeof createUser>[0] = {}) {
  const u = await createUser({ role: 'Student', ...overrides });
  users.push(u.id);
  return u;
}
type U = Awaited<ReturnType<typeof user>>;
async function api(u: U, path: string, body: unknown = {}) {
  const token = jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.19.3.${++ip % 250}`, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
}
async function buyPass(u: U, tier: 'BASIC' | 'MENTOR') {
  const res = await api(u, `/api/payments/checkout/mentor-pass/${tier}`);
  expect(res.status).toBe(201);
  const { paymentId } = (await res.json()) as { paymentId: string };
  await applyBogPaymentResult(paymentId, 'completed', {});
  return paymentId;
}
async function mentorCourse(teacherId: string) {
  const course = await prisma.mentorCourse.create({
    data: {
      teacherId, title: 'Algebra', audience: 'grade 9', goals: 'equations', startDate: new Date('2026-12-01'), endDate: new Date('2026-12-31'),
      weekdays: [1], minutesPerLesson: 45, taskTypes: [], excludedDates: [], status: 'ACTIVE', joinCode: `P${randomUUID().replace(/-/g, '').slice(0, 9).toUpperCase()}`,
    },
  });
  courses.push(course.id);
  const mod = await prisma.mentorModule.create({ data: { courseId: course.id, position: 1, title: 'M1', summary: 's', weight: 1 } });
  const lesson = await prisma.mentorLesson.create({
    data: { courseId: course.id, moduleId: mod.id, position: 1, date: new Date('2026-12-01'), title: 'Linear equations', objectives: ['solve ax+b=c'], topics: ['t'], plan: { summary: 'We solve linear equations.', flow: [], realWorldExample: '', practiceIdeas: [], homework: { description: 'd', deliverable: 'x' } }, sourceChunkIds: [] },
  });
  return { course, lesson };
}
/** A group after the teacher's free ones (FREE_TEACHER_LIMITS.courses): no free BASIC seat there, so the pass rules apply alone. */
async function paidGroup(teacherId: string) {
  for (let i = 0; i < FREE_TEACHER_LIMITS.courses; i++) await mentorCourse(teacherId);
  return mentorCourse(teacherId);
}
async function enroll(courseId: string, studentId: string) {
  return prisma.mentorEnrollment.create({ data: { courseId, studentId } });
}
const tasksDraft = (n: number) => ({ tasks: Array.from({ length: n }, (_, i) => ({ type: 'SHORT_ANSWER', difficulty: 'medium', title: `Task ${i}`, instructions: 'Solve 2x+1=5', modelAnswer: 'x=2', rubric: ['correct x'] })) });

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/payments', paymentsRouter);
  app.use(errorHandler);
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(createBogOrder).mockImplementation(async () => ({ bogOrderId: `mp-${randomUUID()}`, redirectUrl: 'https://payments.example.test/mentor' }));
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.mentorCourse.deleteMany({ where: { id: { in: courses } } });
  await prisma.mentorCourse.deleteMany({ where: { teacherId: { in: users } } });
  const grants = await prisma.accessGrant.findMany({ where: { userId: { in: users } }, select: { id: true } });
  await prisma.mentorPassReminder.deleteMany({ where: { grantId: { in: grants.map((g) => g.id) } } });
  await prisma.accessGrant.deleteMany({ where: { OR: [{ userId: { in: users } }, { createdById: { in: users } }] } });
  await prisma.notification.deleteMany({ where: { userId: { in: users } } });
  await prisma.bogPayment.deleteMany({ where: { userId: { in: users } } });
  await prisma.promoCode.deleteMany({ where: { code: { startsWith: 'MPTEST' } } });
  await prisma.mentorUsageDay.deleteMany({ where: { studentId: { in: users } } });
  await prisma.mentorAiUsage.deleteMany({ where: { userId: { in: users } } });
  await prisma.mentorTeacherUsage.deleteMany({ where: { teacherId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

test('checkout charges the tier price from the server, and access starts only after the verified payment', async () => {
  const teacher = await user();
  const student = await user();
  const { course } = await paidGroup(teacher.id);
  const res = await api(student, '/api/payments/checkout/mentor-pass/basic', { price: 1, amount: 1 });
  expect(res.status).toBe(201);
  const { paymentId } = (await res.json()) as { paymentId: string };
  expect((await prisma.bogPayment.findUniqueOrThrow({ where: { id: paymentId } })).amount).toBe(700);
  expect(jest.mocked(createBogOrder).mock.calls[0][0].amount).toBe(700);
  expect(await resolveSeat(student.id, course.id)).toBeNull();

  await Promise.all([applyBogPaymentResult(paymentId, 'completed', {}), applyBogPaymentResult(paymentId, 'completed', {})]);
  expect(await prisma.accessGrant.count({ where: { userId: student.id } })).toBe(1); // a repeated callback grants nothing twice
  expect(await resolveSeat(student.id, course.id)).toMatchObject({ tier: 'BASIC', source: 'PASS' });

  const mentor = await api(student, '/api/payments/checkout/mentor-pass/MENTOR');
  expect((await prisma.bogPayment.findUniqueOrThrow({ where: { id: ((await mentor.json()) as { paymentId: string }).paymentId } })).amount).toBe(2900);
  expect((await api(student, '/api/payments/checkout/mentor-pass/GOLD')).status).toBe(404);
});

test('a 100% promo code gives a free pass without a BOG order, and the tier limits still apply', async () => {
  const teacher = await user();
  const student = await user();
  const { course } = await mentorCourse(teacher.id);
  const code = `MPTEST${randomUUID().slice(0, 6).toUpperCase()}`;
  await prisma.promoCode.create({ data: { code, discountPercent: 100, applicableType: 'AI_TOOL', applicableTargetIds: ['mentor-pass:MENTOR'], maxUses: 30, isActive: true } });
  const res = await api(student, '/api/payments/checkout/mentor-pass/MENTOR', { promoCode: code.toLowerCase() });
  expect(res.status).toBe(201);
  expect(((await res.json()) as { redirectUrl: string | null }).redirectUrl).toBeNull();
  expect(createBogOrder).not.toHaveBeenCalled();
  const seat = await resolveSeat(student.id, course.id);
  expect(seat).toMatchObject({ tier: 'MENTOR', source: 'PASS' });
  expect(seat!.limits!.monthlyCapGel).toBe(4.9);
  expect(MENTOR_TIER_LIMITS.BASIC.monthlyCapGel).toBe(1.2); // 80% margin: cap = 0.17 x price
  // The same code does not open the other tier.
  expect((await api(await user(), '/api/payments/checkout/mentor-pass/BASIC', { promoCode: code })).status).toBe(400);
});

test('a teacher with the tool (school / pilot) covers the class; in a paid group without it the student needs a pass before any AI call', async () => {
  const freeTeacher = await user();
  const pilotTeacher = await user();
  await prisma.accessGrant.create({ data: { resourceType: 'DIGITAL_TOOL', resourceId: 'course-mentor', userId: pilotTeacher.id, expiresAt: new Date(Date.now() + 30 * DAY), createdById: pilotTeacher.id } });
  const student = await user();
  const free = await paidGroup(freeTeacher.id);
  const pilot = await mentorCourse(pilotTeacher.id);
  await enroll(free.course.id, student.id);
  await enroll(pilot.course.id, student.id);

  await expect(startLessonSession(student.id, free.course.id, free.lesson.id, 'ka')).rejects.toMatchObject({ status: 402, code: 'PASS_REQUIRED' });
  expect(mockMini).not.toHaveBeenCalled();
  expect(await resolveSeat(student.id, pilot.course.id)).toMatchObject({ tier: 'MENTOR', source: 'TEACHER' });
  const session = await startLessonSession(student.id, pilot.course.id, pilot.lesson.id, 'ka');
  expect(session.messages[0].content).toBe('mentor reply');
});

test('BASIC: the lesson opens from its plan with no AI, the chat is a 3-message daily trial, the evaluation is skipped', async () => {
  const teacher = await user();
  const student = await user();
  const { course, lesson } = await mentorCourse(teacher.id);
  await enroll(course.id, student.id);
  await buyPass(student, 'BASIC');
  const session = await startLessonSession(student.id, course.id, lesson.id, 'ka');
  expect(mockMini).not.toHaveBeenCalled();
  expect(session.messages[0].content).toContain('Linear equations');
  for (let i = 0; i < MENTOR_TIER_LIMITS.BASIC.daily.messages; i++) await sendStudentMessage(student.id, session.id, `question ${i}`);
  await expect(sendStudentMessage(student.id, session.id, 'one more')).rejects.toMatchObject({ status: 429, code: 'BASIC_CHAT_LIMIT' });
  const done = await finishLessonSession(student.id, session.id);
  expect(done.status).toBe('COMPLETED');
  expect(mockJson).not.toHaveBeenCalled();
});

test('BASIC: practice is generated once per lesson and shared by the class; grading stops at the monthly cap', async () => {
  const teacher = await user();
  const a = await user();
  const b = await user();
  const { course, lesson } = await mentorCourse(teacher.id);
  for (const s of [a, b]) { await enroll(course.id, s.id); await buyPass(s, 'BASIC'); }
  mockJson.mockResolvedValueOnce(tasksDraft(4));
  const sa = await startLessonSession(a.id, course.id, lesson.id, 'ka');
  const sb = await startLessonSession(b.id, course.id, lesson.id, 'ka');
  const ta = await generateTasks(a.id, sa.id, { homework: false });
  const tb = await generateTasks(b.id, sb.id, { homework: false });
  expect(mockJson).toHaveBeenCalledTimes(1); // the second student got the stored set
  expect(tb.map((t) => (t.content as { title: string }).title)).toEqual(ta.map((t) => (t.content as { title: string }).title));
  await expect(generateTasks(a.id, sa.id, { homework: false })).rejects.toMatchObject({ code: 'BASIC_PRACTICE_DONE' });

  // Fill this month's AI checks, then the next answer is kept for the teacher without an AI call.
  const cap = MENTOR_TIER_LIMITS.BASIC.aiGradesPerMonth!;
  const filler = await prisma.mentorTask.findFirstOrThrow({ where: { sessionId: sa.id } });
  await prisma.mentorTask.createMany({ data: Array.from({ length: cap }, () => ({ sessionId: sa.id, type: 'SHORT_ANSWER' as const, content: {}, answerKey: { modelAnswer: 'x', rubric: ['r'] }, gradedAt: new Date(), score: 50 })) });
  mockJson.mockClear();
  const kept = await submitTask(a.id, filler.id, { answer: 'x = 2' });
  expect(mockJson).not.toHaveBeenCalled();
  expect(kept.submittedAt).not.toBeNull();
  expect(kept.gradedAt).toBeNull();
});

test('BASIC: an already graded open answer is not graded again (20 grades a month = 20 gradings)', async () => {
  const teacher = await user();
  const student = await user();
  const { course, lesson } = await mentorCourse(teacher.id);
  await enroll(course.id, student.id);
  await buyPass(student, 'BASIC');
  mockJson.mockResolvedValueOnce(tasksDraft(2));
  const session = await startLessonSession(student.id, course.id, lesson.id, 'ka');
  const [task] = await generateTasks(student.id, session.id, { homework: false });
  mockJson.mockResolvedValueOnce({ score: 80, feedback: 'good', mistakes: [] });
  const graded = await submitTask(student.id, task.id, { answer: 'x = 2' });
  expect(graded.score).toBe(80);
  mockJson.mockClear();
  await expect(submitTask(student.id, task.id, { answer: 'x = 3' })).rejects.toMatchObject({ status: 409, code: 'BASIC_REGRADE' });
  expect(mockJson).not.toHaveBeenCalled();
});

test('QA block 3: a quiz question is answered once — parallel submits of different options cannot all be graded', async () => {
  const teacher = await user();
  const student = await user();
  const { course, lesson } = await mentorCourse(teacher.id);
  await enroll(course.id, student.id);
  await buyPass(student, 'MENTOR');
  mockJson.mockResolvedValueOnce({ tasks: [{ type: 'QUIZ', difficulty: 'easy', title: 'Pick', instructions: '2x+1=5, x=?', options: ['1', '2', '3', '4'], correctOption: 1, modelAnswer: 'x=2', rubric: ['x=2'] }] });
  const session = await startLessonSession(student.id, course.id, lesson.id, 'ka');
  const [task] = await generateTasks(student.id, session.id, { homework: false });
  const results = await Promise.allSettled([0, 1, 2, 3].map((option) => submitTask(student.id, task.id, { answer: String(option) })));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  expect(rejected).toHaveLength(3);
  for (const r of rejected) expect(r.reason).toMatchObject({ status: 409, code: 'ALREADY_ANSWERED' });
  expect(await prisma.mentorTask.count({ where: { id: task.id, gradedAt: { not: null } } })).toBe(1);
  // the one counted answer is in the history exactly once
  expect(await prisma.mentorTaskAttempt.count({ where: { taskId: task.id } })).toBe(1);
});

test('weak-points loop: a resubmitted open answer keeps the wrong first answer (before vs after) and the queue shows the topic', async () => {
  const teacher = await user();
  const student = await user();
  const { course, lesson } = await mentorCourse(teacher.id);
  await enroll(course.id, student.id);
  await buyPass(student, 'MENTOR');
  mockJson.mockResolvedValueOnce({ tasks: [{ type: 'SHORT_ANSWER', difficulty: 'easy', title: 'Explain x', instructions: 'Why is x=2?', modelAnswer: 'Because 2x+1=5', rubric: ['solves for x'] }] });
  const session = await startLessonSession(student.id, course.id, lesson.id, 'ka');
  const [task] = await generateTasks(student.id, session.id, { homework: false });
  mockJson.mockResolvedValueOnce({ score: 40, feedback: 'Not solved', strengths: [], mistakes: ['did not isolate x'] });
  const first = await submitTask(student.id, task.id, { answer: 'x is 3' });
  expect(first).toMatchObject({ weakSpot: { status: 'WEAK' } });
  mockJson.mockResolvedValueOnce({ score: 95, feedback: 'Correct', strengths: ['clear'], mistakes: [] });
  await submitTask(student.id, task.id, { answer: 'x is 2 because 2x=4' });

  const attempts = await prisma.mentorTaskAttempt.findMany({ where: { taskId: task.id }, orderBy: { attemptNo: 'asc' } });
  expect(attempts.map((a) => [a.attemptNo, a.kind, a.score, a.answer])).toEqual([[1, 'INITIAL', 40, 'x is 3'], [2, 'RESUBMIT', 95, 'x is 2 because 2x=4']]);
  expect(attempts[0].mistakes).toEqual(['did not isolate x']);
  expect(await prisma.mentorTask.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ score: 95, answer: 'x is 2 because 2x=4' });

  const view = await getMyMastery(student.id, course.id);
  const topic = view.topics.find((t) => t.topic === attempts[0].topic)!;
  expect(topic).toMatchObject({ status: 'PRACTICING', everWeak: true, firstScore: 40, currentScore: 68, sourceLesson: { id: lesson.id }, missed: ['Explain x'] });
  expect(topic.history.map((h) => h.score)).toEqual([40, 95]);
  // another student cannot read or practise this row
  const other = await user();
  await expect(getMyMastery(other.id, course.id)).rejects.toMatchObject({ code: 'NOT_ENROLLED' });
  await expect(practiceWeakTopic(other.id, course.id, topic.id)).rejects.toMatchObject({ status: 404 });
});

test('tier daily caps and the monthly AI ceiling apply to mentor-course calls only when a tier is passed', async () => {
  const student = await user();
  const tier = MENTOR_TIER_LIMITS.MENTOR;
  // Past the 4.9 GEL ceiling (≈ 1.8 USD; this row is 4.2 USD ≈ 11 GEL): refused for the MENTOR tier, still allowed under the 35 GEL default.
  await prisma.mentorAiUsage.create({ data: { userId: student.id, kind: 'CHAT_MINI', model: 'test', promptTokens: 1, completionTokens: 1, costMicroUsd: 4_200_000 } });
  await expect(consumeUsage(student.id, 'messages', { tier })).rejects.toMatchObject({ code: 'MONTHLY_AI_BUDGET' });
  await expect(consumeUsage(student.id, 'messages')).resolves.toBeUndefined();
  const basic = await user();
  for (let i = 0; i < MENTOR_TIER_LIMITS.BASIC.daily.messages; i++) await consumeUsage(basic.id, 'messages', { tier: MENTOR_TIER_LIMITS.BASIC });
  await expect(consumeUsage(basic.id, 'messages', { tier: MENTOR_TIER_LIMITS.BASIC })).rejects.toMatchObject({ code: 'DAILY_LIMIT' });
  await expect(consumeUsage(basic.id, 'escalations', { tier: MENTOR_TIER_LIMITS.BASIC })).rejects.toBeInstanceOf(CourseMentorError);
});

test('a free teacher is limited to 2 courses, 6 planner runs and 50 OCR pages in total; a teacher with the tool is not', async () => {
  const free = await user();
  for (let i = 0; i < FREE_TEACHER_LIMITS.courses; i++) await mentorCourse(free.id);
  await expect(assertCanCreateCourse(free.id)).rejects.toMatchObject({ code: 'FREE_LIMIT_COURSES' });
  const runs = await Promise.allSettled(Array.from({ length: FREE_TEACHER_LIMITS.planRuns + 3 }, () => claimPlanRun(free.id)));
  expect(runs.filter((r) => r.status === 'fulfilled')).toHaveLength(FREE_TEACHER_LIMITS.planRuns);
  const school = await user({ adminRole: 'SUPER_ADMIN' });
  for (let i = 0; i < FREE_TEACHER_LIMITS.courses; i++) await mentorCourse(school.id);
  await expect(assertCanCreateCourse(school.id)).resolves.toBeUndefined();
});

test('free plan limits: 2 courses, 6 planner runs, 50 OCR pages; MENTOR 29 GEL with a 4.9 GEL cap, BASIC 7 GEL with a 1.2 GEL cap', () => {
  expect(FREE_TEACHER_LIMITS).toMatchObject({ courses: 2, planRuns: 6, ocrPages: 50 });
  expect(MENTOR_TIER_LIMITS.MENTOR.monthlyCapGel).toBe(4.9);
  expect(MENTOR_TIER_LIMITS.BASIC.monthlyCapGel).toBe(1.2);
});

test('a grant cohort is capped at 30 students (409 GROUP_FULL); a student already in keeps the place; the plan card limit is only for grants', async () => {
  const pilot = await user();
  await prisma.accessGrant.create({ data: { resourceType: 'DIGITAL_TOOL', resourceId: 'course-mentor', userId: pilot.id, expiresAt: new Date(Date.now() + 30 * DAY), createdById: pilot.id } });
  expect(await teacherCohortLimit(pilot.id)).toBe(TEACHER_COHORT_MAX_STUDENTS);
  const { course } = await mentorCourse(pilot.id);
  const first = await user();
  await joinCourseByCode(first.id, course.joinCode!);
  const others = await Promise.all(Array.from({ length: TEACHER_COHORT_MAX_STUDENTS - 1 }, () => user()));
  await prisma.mentorEnrollment.createMany({ data: others.map((o) => ({ courseId: course.id, studentId: o.id })) });
  await expect(joinCourseByCode((await user()).id, course.joinCode!)).rejects.toMatchObject({ status: 409, code: 'GROUP_FULL' });
  await expect(joinCourseByCode(first.id, course.joinCode!)).resolves.toMatchObject({ courseId: course.id }); // already in
  expect(await teacherCohortLimit((await user({ adminRole: 'SUPER_ADMIN' })).id)).toBeNull();
  expect(await teacherCohortLimit((await user()).id)).toBeNull();
});

test('parallel course creates past the free limit are removed again, oldest kept', async () => {
  const teacher = await user();
  const made = [];
  for (let i = 0; i < FREE_TEACHER_LIMITS.courses + 2; i++) made.push((await mentorCourse(teacher.id)).course.id); // all passed the count check together
  const results = await Promise.allSettled(made.map((id) => enforceCourseLimit(teacher.id, id)));
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2);
  expect((await prisma.mentorCourse.findMany({ where: { teacherId: teacher.id }, select: { id: true } })).map((c) => c.id).sort()).toEqual(made.slice(0, FREE_TEACHER_LIMITS.courses).sort());
});

test('free-plan OCR pages are reserved before OCR, so parallel uploads cannot overspend; unused pages come back', async () => {
  const teacher = await user();
  const { course } = await mentorCourse(teacher.id);
  const reservations = await Promise.all(Array.from({ length: 6 }, () => reserveOcrPages(course.id)));
  const total = reservations.reduce((sum, r) => sum + (r.limit ?? 0), 0);
  expect(total).toBeLessThanOrEqual(FREE_TEACHER_LIMITS.ocrPages);
  expect(total).toBeGreaterThan(0);
  for (const r of reservations) await r.settle(0);
  expect((await prisma.mentorTeacherUsage.findUniqueOrThrow({ where: { teacherId: teacher.id } })).ocrPages).toBe(0);
  const one = await reserveOcrPages(course.id);
  await one.settle(7);
  expect((await prisma.mentorTeacherUsage.findUniqueOrThrow({ where: { teacherId: teacher.id } })).ocrPages).toBe(7);
});

test('only an admin or an admin grant makes a teacher cover the class; the 29 GEL AI tools pass does not', async () => {
  const teacher = await user();
  await prisma.accessGrant.create({ data: { resourceType: 'DIGITAL_TOOL', resourceId: 'course-mentor', userId: teacher.id, expiresAt: new Date(Date.now() + 30 * DAY), note: `${AI_TOOL_PAYMENT_NOTE}x`, createdById: teacher.id } });
  expect(await teacherHasTool(teacher.id)).toBe(false);
});

test('reminders: "ends soon" and "ended" go out once each; a renewed pass is not reminded', async () => {
  const student = await user();
  const renewed = await user();
  const now = new Date();
  const soon = await prisma.accessGrant.create({ data: { resourceType: 'DIGITAL_TOOL', resourceId: 'mentor-pass-mentor', userId: student.id, startsAt: new Date(now.getTime() - 28 * DAY), expiresAt: new Date(now.getTime() + 2 * DAY), note: 'MENTOR_STUDENT_PASS:t1', createdById: student.id } });
  await prisma.accessGrant.create({ data: { resourceType: 'DIGITAL_TOOL', resourceId: 'mentor-pass-basic', userId: renewed.id, startsAt: new Date(now.getTime() - 28 * DAY), expiresAt: new Date(now.getTime() + 2 * DAY), note: 'MENTOR_STUDENT_PASS:t2', createdById: renewed.id } });
  await prisma.accessGrant.create({ data: { resourceType: 'DIGITAL_TOOL', resourceId: 'mentor-pass-basic', userId: renewed.id, startsAt: new Date(now.getTime() + 2 * DAY), expiresAt: new Date(now.getTime() + 32 * DAY), note: 'MENTOR_STUDENT_PASS:t3', createdById: renewed.id } });

  await sweepMentorPassReminders(now);
  await sweepMentorPassReminders(now);
  expect(await prisma.notification.count({ where: { userId: student.id, type: 'MENTOR_PASS_REMINDER' } })).toBe(1);
  expect(await prisma.notification.count({ where: { userId: renewed.id } })).toBe(0);

  await sweepMentorPassReminders(new Date(soon.expiresAt!.getTime() + 3600_000));
  await sweepMentorPassReminders(new Date(soon.expiresAt!.getTime() + 7200_000));
  expect(await prisma.mentorPassReminder.findMany({ where: { grantId: soon.id }, select: { kind: true }, orderBy: { kind: 'asc' } })).toEqual([{ kind: 'ENDED' }, { kind: 'SOON' }]);
});

test('an early renewal queues after the running period; refunding the first period moves the renewal forward', async () => {
  const teacher = await user();
  const student = await user();
  const { course } = await mentorCourse(teacher.id);
  const first = await buyPass(student, 'MENTOR');
  await buyPass(student, 'MENTOR');
  const grants = await prisma.accessGrant.findMany({ where: { userId: student.id, resourceId: 'mentor-pass-mentor' }, orderBy: { expiresAt: 'asc' } });
  expect(grants).toHaveLength(2);
  expect(grants[1].startsAt!.getTime()).toBe(grants[0].expiresAt!.getTime());
  await prisma.$transaction((tx) => revokeMentorPassPayment(tx, first));
  const seat = await resolveSeat(student.id, course.id);
  expect(seat).toMatchObject({ tier: 'MENTOR', source: 'PASS' });
  expect(Math.abs(seat!.expiresAt!.getTime() - (Date.now() + 30 * DAY))).toBeLessThan(60_000);
});

test('a refunded pass stops at once', async () => {
  const teacher = await user();
  const student = await user();
  const { course } = await paidGroup(teacher.id);
  const paymentId = await buyPass(student, 'MENTOR');
  expect(await resolveSeat(student.id, course.id)).not.toBeNull();
  await prisma.$transaction((tx) => revokeMentorPassPayment(tx, paymentId));
  expect(await resolveSeat(student.id, course.id)).toBeNull();
});
