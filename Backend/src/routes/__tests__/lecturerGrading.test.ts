// The lecturer grading screen's API: who may call it, which students it lists (waiting first), and that a grade is saved,
// recounted into the readiness total and written to the audit log. Real routes and test database.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createCourse, createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import readinessRoutes from '../readinessPassport';

type Who = { id: string; role: string; email: string };
let server: Server;
let base = '';
let courseId = '';
let admin: Who;
let student: Who;
let other: Who;
const users: string[] = [];

function api(who: Who | null, method: string, path: string, body?: unknown) {
  const token = who ? jwt.sign({ userId: who.id, role: who.role, email: who.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' }) : null;
  return fetch(`${base}/api/readiness${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
}
const data = async (res: Response) => ((await res.json()) as { data: any }).data;
async function user(overrides: Parameters<typeof createUser>[0] = {}): Promise<Who> {
  const u = await createUser(overrides);
  users.push(u.id);
  return { id: u.id, role: u.role, email: u.email };
}

beforeAll(async () => {
  admin = await user({ adminRole: 'SUPER_ADMIN' });
  student = await user({ name: 'Ana Learner' });
  other = await user({ name: 'Beka Learner' });
  courseId = (await createCourse({})).id;
  await prisma.exam.create({ data: { courseId, aiPromptContext: 'test' } });
  for (const u of [student, other, admin]) await prisma.courseEnrollment.create({ data: { userId: u.id, courseId } });

  const app = express();
  app.use(express.json());
  app.use('/api', readinessRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.exam.deleteMany({ where: { courseId } });
  await prisma.courseEnrollment.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { id: courseId } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

it('is closed to guests and students', async () => {
  for (const path of ['/admin/courses', `/admin/courses/${courseId}/students`]) {
    expect((await api(null, 'GET', path)).status).toBe(401);
    expect((await api(student, 'GET', path)).status).toBe(403);
  }
  expect((await api(student, 'POST', `/${courseId}/lecturer-grade`, { studentId: student.id, lecturerScore: 100 })).status).toBe(403);
});

it('lists courses with an exam and their students, without staff and without writing anything', async () => {
  expect((await data(await api(admin, 'GET', '/admin/courses'))).map((c: { id: string }) => c.id)).toContain(courseId);
  const list = await data(await api(admin, 'GET', `/admin/courses/${courseId}/students`));
  expect(list).toMatchObject({ total: 2, page: 1, pages: 1, threshold: 90 });
  expect(list.students.map((s: { name: string }) => s.name)).toEqual(['Ana Learner', 'Beka Learner']);
  expect(list.students[0]).toMatchObject({ graded: false, lecturerScore: 0, eligibleForExam: false });
  expect(await prisma.courseReadinessRecord.count({ where: { courseId } })).toBe(0);
});

it('saves the grade, moves the student behind the waiting ones and logs who graded', async () => {
  const res = await api(admin, 'POST', `/${courseId}/lecturer-grade`, { studentId: student.id, lecturerScore: 80, lecturerNote: 'Clear pitch.' });
  expect(res.status).toBe(200);
  const list = await data(await api(admin, 'GET', `/admin/courses/${courseId}/students`));
  expect(list.students.map((s: { name: string }) => s.name)).toEqual(['Beka Learner', 'Ana Learner']);
  const graded = list.students[1];
  expect(graded).toMatchObject({ graded: true, lecturerScore: 80, lecturerNote: 'Clear pitch.' });
  expect(graded.totalScore).toBe(Math.floor((graded.aiMentorScore + graded.attendanceScore + graded.assignmentsScore + 80) / 4));
  expect(await prisma.auditLog.count({ where: { performedById: admin.id, action: 'readiness.lecturerGrade' } })).toBe(1);
  expect((await data(await api(admin, 'GET', `/admin/courses/${courseId}/students?search=beka`))).total).toBe(1);
});

it('refuses a score out of range, an over-long note and a student without access', async () => {
  const outsider = await user();
  const post = (body: unknown) => api(admin, 'POST', `/${courseId}/lecturer-grade`, body).then((r) => r.status);
  expect(await post({ studentId: student.id, lecturerScore: 101 })).toBe(400);
  expect(await post({ studentId: student.id, lecturerScore: 50, lecturerNote: 'x'.repeat(2001) })).toBe(400);
  expect(await post({ studentId: outsider.id, lecturerScore: 50 })).toBe(403);
});
