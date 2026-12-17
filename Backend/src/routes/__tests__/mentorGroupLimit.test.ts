/**
 * Course Mentor — the hard cap of students in one teacher-led group (config MENTOR_GROUP_MAX_STUDENTS = 30): the 31st student is
 * refused with 409 GROUP_FULL on the join route, parallel joins cannot pass the cap, a student already in keeps the place, the
 * teacher's list carries the "used / max" counter, and self-paced AI-led catalog courses are not capped.
 * Real test database rows (cdc_platform_test); no AI model is called.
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
import { errorHandler } from '../../middleware/errorHandler';
import courseMentorLearnRouter from '../courseMentorLearn';
import { MENTOR_GROUP_MAX_STUDENTS, FREE_TEACHER_LIMITS } from '../../config/courseMentorPricing';
import { joinCourseByCode } from '../../services/courseMentorAgent/enrollmentService';
import { capacitiesForTeacher, groupStudentLimit } from '../../services/courseMentorAgent/seats/groupCapacity';
import { listTeacherCourses } from '../../services/courseMentorAgent/courseService';

const MAX = MENTOR_GROUP_MAX_STUDENTS.free;
let server: Server;
let base: string;
let ip = 0;
const users: string[] = [];

async function user() {
  const u = await createUser({ role: 'Student' });
  users.push(u.id);
  return u;
}
type U = Awaited<ReturnType<typeof user>>;
async function join(u: U, code: string) {
  const token = jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${base}/api/course-mentor/learn/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.19.7.${++ip % 250}`, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ code }),
  });
}
async function group(teacherId: string) {
  return prisma.mentorCourse.create({
    data: {
      teacherId, title: 'Algebra', audience: 'grade 9', goals: 'equations', startDate: new Date('2026-12-01'), endDate: new Date('2026-12-31'),
      weekdays: [1], minutesPerLesson: 45, taskTypes: [], excludedDates: [], status: 'ACTIVE', joinCode: `G${randomUUID().replace(/-/g, '').slice(0, 9).toUpperCase()}`,
    },
  });
}
/** Seats n students directly (no join) so the cap is reached without n HTTP calls. */
async function fill(courseId: string, n: number) {
  const students = await Promise.all(Array.from({ length: n }, () => user()));
  await prisma.mentorEnrollment.createMany({ data: students.map((s) => ({ courseId, studentId: s.id })) });
  return students;
}

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/course-mentor/learn', courseMentorLearnRouter);
  app.use(errorHandler);
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.mentorCourse.deleteMany({ where: { teacherId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

test('the limits are 30 for a free and for a paid group and are configured apart', () => {
  expect(MENTOR_GROUP_MAX_STUDENTS).toEqual({ free: 30, paid: 30 });
});

test('the 31st student is refused with 409 GROUP_FULL on the join route; the 30th gets in', async () => {
  const teacher = await user();
  const course = await group(teacher.id);
  await fill(course.id, MAX - 1);
  const thirtieth = await join(await user(), course.joinCode);
  expect(thirtieth.status).toBe(200);
  const refused = await join(await user(), course.joinCode);
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ code: 'GROUP_FULL' });
  expect(await prisma.mentorEnrollment.count({ where: { courseId: course.id, active: true } })).toBe(MAX);
});

test('a student already in the full group keeps the place and can join again', async () => {
  const course = await group((await user()).id);
  const [first] = await fill(course.id, MAX);
  await expect(joinCourseByCode(first.id, course.joinCode)).resolves.toMatchObject({ courseId: course.id });
  await expect(joinCourseByCode((await user()).id, course.joinCode)).rejects.toMatchObject({ status: 409, code: 'GROUP_FULL' });
});

test('an inactive (removed) student cannot use re-joining to pass a full group', async () => {
  const course = await group((await user()).id);
  const students = await fill(course.id, MAX);
  await prisma.mentorEnrollment.update({ where: { courseId_studentId: { courseId: course.id, studentId: students[0].id } }, data: { active: false } });
  const newcomer = await user();
  await joinCourseByCode(newcomer.id, course.joinCode); // takes the freed place
  await expect(joinCourseByCode(students[0].id, course.joinCode)).rejects.toMatchObject({ code: 'GROUP_FULL' });
});

test('parallel joins cannot pass the cap: of 40 simultaneous joins exactly 30 succeed', async () => {
  const course = await group((await user()).id);
  const students = await Promise.all(Array.from({ length: MAX + 10 }, () => user()));
  const results = await Promise.allSettled(students.map((s) => joinCourseByCode(s.id, course.joinCode)));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(MAX);
  for (const r of results.filter((x): x is PromiseRejectedResult => x.status === 'rejected')) expect(r.reason).toMatchObject({ status: 409, code: 'GROUP_FULL' });
  expect(await prisma.mentorEnrollment.count({ where: { courseId: course.id, active: true } })).toBe(MAX);
}, 60_000);

test('the first FREE_TEACHER_LIMITS groups are free, later ones paid; the teacher list carries used / max', async () => {
  const teacher = await user();
  const made: Awaited<ReturnType<typeof group>>[] = [];
  for (let i = 0; i < FREE_TEACHER_LIMITS.courses + 1; i++) made.push(await group(teacher.id));
  await fill(made[0].id, 12);
  const caps = await capacitiesForTeacher(teacher.id, made.map((c) => c.id));
  expect(caps.get(made[0].id)).toEqual({ kind: 'free', used: 12, max: MENTOR_GROUP_MAX_STUDENTS.free, full: false });
  expect(caps.get(made[FREE_TEACHER_LIMITS.courses].id)).toMatchObject({ kind: 'paid', used: 0, max: MENTOR_GROUP_MAX_STUDENTS.paid });
  const listed = await listTeacherCourses(teacher.id);
  expect(listed.find((c) => c.id === made[0].id)?.capacity).toMatchObject({ used: 12, max: MAX, full: false });
});

test('a self-paced AI-led catalog course (CourseAgentConfig) has no group limit', async () => {
  const course = await group((await user()).id);
  await fill(course.id, MAX);
  jest.spyOn(prisma.courseAgentConfig, 'count').mockResolvedValue(1);
  expect(await groupStudentLimit(course)).toBeNull();
  await expect(joinCourseByCode((await user()).id, course.joinCode)).resolves.toMatchObject({ courseId: course.id });
});
