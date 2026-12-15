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

it('lets a super admin force-delete a published AI course with money, refunds and a mentor structure', async () => {
  const { admin, manager, student, course, remove } = await setup();
  await prisma.course.update({ where: { id: course.id }, data: { status: 'PUBLISHED', deliveryMode: 'AI_AGENT_COURSE' } });
  const mentor = await prisma.mentorCourse.create({ data: { teacherId: admin.id, title: 'T', audience: 'a', goals: 'g', teachingLocale: 'ka', startDate: new Date(), endDate: new Date(), weekdays: [1], minutesPerLesson: 30, taskTypes: [], excludedDates: [], joinCode: randomUUID().slice(0, 12) } });
  await prisma.courseAgentConfig.create({ data: { courseId: course.id, mentorCourseId: mentor.id, topic: 'test', ragBuildStatus: 'READY' } });
  await prisma.courseEnrollment.create({ data: { courseId: course.id, userId: student.id } });
  const paid = await prisma.bogPayment.create({ data: { userId: student.id, purpose: 'COURSE', paymentModel: 'DIRECT', referenceId: course.id, bogOrderId: randomUUID(), amount: 1000, currency: 'GEL', status: 'COMPLETED' } });
  await prisma.bogRefund.create({ data: { bogPaymentId: paid.id, amount: 500, requestedById: admin.id } });
  await prisma.bogPayment.create({ data: { userId: student.id, purpose: 'COURSE', paymentModel: 'DIRECT', referenceId: course.id, bogOrderId: randomUUID(), amount: 1000, currency: 'GEL' } });

  expect((await remove(manager, true)).status).toBe(403);
  const plain = await remove(admin);
  expect(plain.status).toBe(409);
  expect((await remove(admin, true)).status).toBe(204);

  expect(await prisma.course.findUnique({ where: { id: course.id } })).toBeNull();
  expect(await prisma.bogPayment.count({ where: { referenceId: course.id } })).toBe(0);
  expect(await prisma.bogRefund.count({ where: { bogPaymentId: paid.id } })).toBe(0);
  expect(await prisma.mentorCourse.findUnique({ where: { id: mentor.id } })).toBeNull();
  const log = await prisma.auditLog.findFirstOrThrow({ where: { targetId: course.id, action: 'course.force-delete' } });
  expect(JSON.stringify(log.metadata)).toContain(paid.bogOrderId);
});

it("only unlinks a teacher's own class that was linked to the course by hand", async () => {
  const { admin, course, remove } = await setup();
  const mentor = await prisma.mentorCourse.create({ data: { teacherId: admin.id, title: 'Own class', audience: 'a', goals: 'g', teachingLocale: 'ka', startDate: new Date(), endDate: new Date(), weekdays: [1], minutesPerLesson: 30, taskTypes: [], excludedDates: [], joinCode: randomUUID().slice(0, 12) } });
  await prisma.courseAgentConfig.create({ data: { courseId: course.id, mentorCourseId: mentor.id, topic: 'test' } });
  expect((await remove(admin, true)).status).toBe(204);
  expect(await prisma.mentorCourse.findUnique({ where: { id: mentor.id } })).not.toBeNull();
  await prisma.mentorCourse.delete({ where: { id: mentor.id } });
});

it('takes the course pass payments and returns a held gift card, but leaves other money and shared orders alone', async () => {
  const { admin, student, course, remove } = await setup();
  const other = await createCourse({});
  courses.push(other.id);
  const gift = await prisma.promoCode.create({ data: { code: `GC-${randomUUID()}`, discountAmount: 0, currentUses: 1, isGiftCard: true } });
  const pay = (purpose: 'COURSE' | 'LEARNING_PASS', referenceId: string, extra: Record<string, unknown> = {}) =>
    prisma.bogPayment.create({ data: { userId: student.id, purpose, paymentModel: 'DIRECT', referenceId, bogOrderId: randomUUID(), amount: 1000, currency: 'GEL', ...extra } });
  const passPayment = await pay('LEARNING_PASS', `PAYG_7_DAY:${course.id}`, { promoCodeId: gift.id, giftCardAmount: 3000 });
  const monthly = await pay('LEARNING_PASS', 'MONTHLY_30_DAY');
  const elsewhere = await pay('COURSE', other.id);
  const shared = await prisma.order.create({ data: { enterprise: 'test', contactEmail: 'test@example.com', quantity: 1, totalPrice: 0, courses: { connect: [{ id: course.id }, { id: other.id }] } } });

  expect((await remove(admin)).status).toBe(409);
  expect((await remove(admin, true)).status).toBe(204);

  expect(await prisma.bogPayment.findUnique({ where: { id: passPayment.id } })).toBeNull();
  expect(await prisma.promoCode.findUniqueOrThrow({ where: { id: gift.id } })).toMatchObject({ discountAmount: 3000, currentUses: 0 });
  expect(await prisma.bogPayment.count({ where: { id: { in: [monthly.id, elsewhere.id] } } })).toBe(2);
  expect(await prisma.order.findUnique({ where: { id: shared.id } })).not.toBeNull();

  await prisma.bogPayment.deleteMany({ where: { id: { in: [monthly.id, elsewhere.id] } } });
  await prisma.promoCode.delete({ where: { id: gift.id } });
});
