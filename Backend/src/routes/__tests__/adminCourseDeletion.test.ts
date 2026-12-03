import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser, createCourse } from '../../test/factories';
import { adminCourseDeletionRouter } from '../courses/catalog';

let server: Server;
let base: string;
const users: string[] = [];
const courses: string[] = [];

beforeAll(async () => {
  const app = express();
  app.use('/api/admin/courses', adminCourseDeletionRouter);
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => res.status(500).json({ message: err.message }));
  await new Promise<void>(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/courses`;
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { targetId: { in: courses } } });
  await prisma.bogPayment.deleteMany({ where: { referenceId: { in: courses } } });
  await prisma.courseCertificate.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.courseEnrollment.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.learningPass.deleteMany({ where: { courseId: { in: courses } } });
  await prisma.order.deleteMany({ where: { courses: { some: { id: { in: courses } } } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  await prisma.$disconnect();
});

async function setup() {
  const admin = await createUser({ adminRole: 'SUPER_ADMIN' });
  const manager = await createUser({ adminRole: 'MANAGER' });
  const student = await createUser();
  users.push(admin.id, manager.id, student.id);
  const course = await createCourse({});
  courses.push(course.id);
  await prisma.course.update({ where: { id: course.id }, data: { status: 'DRAFT' } });
  const token = (user: typeof admin) => jwt.sign({ userId: user.id, email: user.email, role: user.role }, JWT_SECRET);
  const remove = (user: typeof admin, force = false) => fetch(`${base}/${course.id}${force ? '?force=true' : ''}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token(user)}` } });
  return { admin, manager, student, course, remove };
}

it('requires a super admin and force confirmation and atomically removes draft test data', async () => {
  const { admin, manager, student, course, remove } = await setup();
  await prisma.courseEnrollment.create({ data: { courseId: course.id, userId: student.id } });
  const section = await prisma.courseSection.create({ data: { courseId: course.id, title: 'Test', order: 1 } });
  const lesson = await prisma.lesson.create({ data: { sectionId: section.id, title: 'Test', order: 1 } });
  await prisma.lessonProgress.create({ data: { lessonId: lesson.id, userId: student.id } });
  await prisma.courseCertificate.create({ data: { courseId: course.id, userId: student.id, verificationCode: randomUUID() } });
  await prisma.learningPass.create({ data: { courseId: course.id, userId: student.id, kind: 'PAYG_7_DAY', startsAt: new Date(), endsAt: new Date(Date.now() + 60000) } });
  const order = await prisma.order.create({ data: { enterprise: 'test', contactEmail: 'test@example.com', quantity: 1, totalPrice: 0, courses: { connect: { id: course.id } } } });
  expect((await remove(manager, true)).status).toBe(403);
  const blocked = await remove(admin);
  expect(blocked.status).toBe(409);
  expect(await blocked.json()).toMatchObject({ code: 'COURSE_HAS_RECORDS' });
  expect((await remove(admin, true)).status).toBe(204);
  expect(await prisma.course.findUnique({ where: { id: course.id } })).toBeNull();
  expect(await prisma.lessonProgress.count({ where: { lessonId: lesson.id } })).toBe(0);
  expect(await prisma.courseEnrollment.count({ where: { courseId: course.id } })).toBe(0);
  expect(await prisma.courseCertificate.count({ where: { courseId: course.id } })).toBe(0);
  expect(await prisma.learningPass.count({ where: { courseId: course.id } })).toBe(0);
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toBeNull();
  expect(await prisma.auditLog.count({ where: { targetId: course.id, action: 'course.force-delete' } })).toBe(1);
});

it('preserves pending gateway payments even when force is requested', async () => {
  const { admin, student, course, remove } = await setup();
  await prisma.bogPayment.create({ data: { userId: student.id, purpose: 'COURSE', paymentModel: 'DIRECT', referenceId: course.id, bogOrderId: randomUUID(), amount: 1000, currency: 'GEL' } });
  const response = await remove(admin, true);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: 'PENDING_GATEWAY_PAYMENT' });
  expect(await prisma.course.findUnique({ where: { id: course.id } })).not.toBeNull();
});
