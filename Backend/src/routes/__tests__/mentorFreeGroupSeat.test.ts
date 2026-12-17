/**
 * Course Mentor — the free BASIC seat of a teacher's free groups (config FREE_GROUP_SEAT, seats/freeGroupSeat.ts): a verified student
 * learns at BASIC without a pass in the teacher's first 2 groups, never in a later (paid) group; an unverified student gets 403
 * FREE_GROUP_VERIFY_EMAIL; the student's own MENTOR pass and a school seat win; the teacher's shared monthly AI budget stops the
 * free seat with 402 FREE_GROUP_BUDGET, and one student's other AI use counts only up to the BASIC ceiling.
 * Real test database rows (cdc_platform_test); no AI model is called.
 */
import { randomUUID } from 'crypto';
import { prisma } from '../../lib/prisma';
import { createUser } from '../../test/factories';
import { USD_TO_GEL } from '../../config/aiCostBudget';
import { FREE_GROUP_SEAT, FREE_TEACHER_LIMITS, MENTOR_PASS_NOTE, MENTOR_TIER_LIMITS, mentorPassGrantKey } from '../../config/courseMentorPricing';
import { requireSeat, resolveSeat } from '../../services/courseMentorAgent/seats/seatAccess';
import { freeGroupsAiUsedMicroUsd } from '../../services/courseMentorAgent/seats/freeGroupSeat';
import { getTeacherQuota } from '../../services/courseMentorAgent/seats/teacherQuota';
import { getMyCourse } from '../../services/courseMentorAgent/enrollmentService';

const DAY = 86_400_000;
const users: string[] = [];
const gelToMicro = (gel: number) => Math.round((gel / USD_TO_GEL) * 1_000_000);

async function user(overrides: Parameters<typeof createUser>[0] = {}) {
  const u = await createUser({ role: 'Student', ...overrides });
  users.push(u.id);
  return u;
}
async function group(teacherId: string) {
  return prisma.mentorCourse.create({
    data: {
      teacherId, title: 'Algebra', audience: 'grade 9', goals: 'equations', startDate: new Date('2026-12-01'), endDate: new Date('2026-12-31'),
      weekdays: [1], minutesPerLesson: 45, taskTypes: [], excludedDates: [], status: 'ACTIVE', joinCode: `F${randomUUID().replace(/-/g, '').slice(0, 9).toUpperCase()}`,
    },
  });
}
async function student(courseId: string, overrides: Parameters<typeof createUser>[0] = {}) {
  const s = await user(overrides);
  await prisma.mentorEnrollment.create({ data: { courseId, studentId: s.id } });
  return s;
}
async function spend(userId: string, gel: number) {
  await prisma.mentorAiUsage.create({ data: { userId, kind: 'TASK_MAIN', model: 'test', promptTokens: 1, completionTokens: 1, costMicroUsd: gelToMicro(gel) } });
}

afterAll(async () => {
  await prisma.mentorCourse.deleteMany({ where: { teacherId: { in: users } } });
  await prisma.accessGrant.deleteMany({ where: { OR: [{ userId: { in: users } }, { createdById: { in: users } }] } });
  await prisma.mentorAiUsage.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
});

test('a verified student of a free group learns at BASIC without a pass; the teacher quota says so', async () => {
  const teacher = await user();
  const course = await group(teacher.id);
  const s = await student(course.id);
  await expect(requireSeat(s.id, course.id)).resolves.toMatchObject({ tier: 'BASIC', source: 'FREE_GROUP', limits: MENTOR_TIER_LIMITS.BASIC });
  expect((await getTeacherQuota(teacher.id)).freeGroups).toEqual({ groups: FREE_TEACHER_LIMITS.courses, maxStudents: 30, tier: 'BASIC' });
});

test('an unverified student of a free group gets 403 FREE_GROUP_VERIFY_EMAIL, never a free seat', async () => {
  const course = await group((await user()).id);
  const s = await student(course.id, { emailVerifiedAt: null });
  expect(await resolveSeat(s.id, course.id)).toBeNull();
  await expect(requireSeat(s.id, course.id)).rejects.toMatchObject({ status: 403, code: 'FREE_GROUP_VERIFY_EMAIL' });
  expect(await getMyCourse(s.id, course.id)).toMatchObject({ seat: null, freeGroupNeedsEmail: true });
});

test("a teacher's later (paid) group has no free seat: 402 PASS_REQUIRED", async () => {
  const teacher = await user();
  const made = [];
  for (let i = 0; i < FREE_TEACHER_LIMITS.courses + 1; i++) made.push(await group(teacher.id));
  const s = await student(made[FREE_TEACHER_LIMITS.courses].id);
  await expect(requireSeat(s.id, made[FREE_TEACHER_LIMITS.courses].id)).rejects.toMatchObject({ status: 402, code: 'PASS_REQUIRED' });
});

test("the student's own MENTOR pass wins over the free seat, and that student is not part of the teacher's pool", async () => {
  const teacher = await user();
  const course = await group(teacher.id);
  const s = await student(course.id);
  await prisma.accessGrant.create({
    data: { resourceType: 'DIGITAL_TOOL', resourceId: mentorPassGrantKey('MENTOR'), userId: s.id, expiresAt: new Date(Date.now() + 30 * DAY), createdById: s.id, note: `${MENTOR_PASS_NOTE}test` },
  });
  await spend(s.id, 3);
  await expect(requireSeat(s.id, course.id)).resolves.toMatchObject({ tier: 'MENTOR', source: 'PASS' });
  expect(await freeGroupsAiUsedMicroUsd(teacher.id)).toBe(0);
});

test("a school / pilot teacher's class keeps the MENTOR school seat", async () => {
  const pilot = await user();
  await prisma.accessGrant.create({ data: { resourceType: 'DIGITAL_TOOL', resourceId: 'course-mentor', userId: pilot.id, expiresAt: new Date(Date.now() + 30 * DAY), createdById: pilot.id } });
  const course = await group(pilot.id);
  const s = await student(course.id);
  await expect(requireSeat(s.id, course.id)).resolves.toMatchObject({ tier: 'MENTOR', source: 'TEACHER' });
});

test("the teacher's shared monthly budget stops the free seat (402 FREE_GROUP_BUDGET); each student counts up to the BASIC ceiling", async () => {
  const teacher = await user();
  const [first, second] = [await group(teacher.id), await group(teacher.id)];
  const ceiling = MENTOR_TIER_LIMITS.BASIC.monthlyCapGel;
  // One student's heavy use elsewhere (an AI-led course) counts only up to the BASIC ceiling: the pool is not drained.
  const heavy = await student(first.id);
  await spend(heavy.id, 50);
  const fresh = await student(second.id);
  await expect(requireSeat(fresh.id, second.id)).resolves.toMatchObject({ source: 'FREE_GROUP' });
  expect(await freeGroupsAiUsedMicroUsd(teacher.id)).toBe(gelToMicro(ceiling));
  // Enough students at their ceiling, across both free groups, use the whole shared budget.
  const needed = Math.ceil(FREE_GROUP_SEAT.teacherMonthlyAiCapGel / ceiling);
  for (let i = 0; i < needed; i++) await spend((await student(i % 2 ? first.id : second.id)).id, ceiling);
  await expect(requireSeat(fresh.id, second.id)).rejects.toMatchObject({ status: 402, code: 'FREE_GROUP_BUDGET' });
}, 60_000);
