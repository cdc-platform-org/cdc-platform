// "AI Business English for Startups" closes at the learner's OWN pace: no calendar, a lesson is done when its tasks reach the pass bar (70), a finished lesson
// counts in the catalog course, and the certificate gate opens when every lesson is done - in any order, as fast as the learner works. Real database and the
// real certificate route; only the model that writes the lesson evaluation is faked.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../../lib/prisma';
import { JWT_SECRET } from '../../../utils/env';
import { createUser } from '../../../test/factories';
import { errorHandler } from '../../../middleware/errorHandler';
import courseRoutes from '../../../routes/courses';
import courseMentorLearnRoutes from '../../../routes/courseMentorLearn';
import { COURSE, LESSON_COUNT } from '../../../data/aiBusinessEnglish/course';
import { setupCourse } from '../../aiBusinessEnglish/courseSetup';
import { jsonWithModel } from '../../courseMentorAgent/mentorModels';
import { finishLessonSession, getLessonSession, sendStudentMessage, startLessonSession } from '../../courseMentorAgent/lessonRunner';
import { generateTasks } from '../../courseMentorAgent/taskService';
import { getMyCourse } from '../../courseMentorAgent/enrollmentService';
import { utcDay } from '../../courseMentorAgent/usageLimits';
import { joinAgentCourse } from '../access';
import { assertCatalogCourseAccess } from '../progressBridge';

jest.mock('../../courseMentorAgent/mentorModels', () => ({ ...jest.requireActual('../../courseMentorAgent/mentorModels'), jsonWithModel: jest.fn() }));
const model = jest.mocked(jsonWithModel);

const users: string[] = [];
let server: Server;
let base: string;
let courseId = '';
let mentorCourseId = '';
let student: { id: string; role: string; email: string };
let enrollmentId = '';

async function removeCourses() {
  const courses = await prisma.course.findMany({ where: { titleEn: COURSE.titleEn }, include: { agentConfig: true } });
  const ids = courses.map((c) => c.id);
  await prisma.courseCertificate.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.lessonProgress.deleteMany({ where: { lesson: { section: { courseId: { in: ids } } } } });
  await prisma.courseEnrollment.deleteMany({ where: { courseId: { in: ids } } });
  await prisma.course.deleteMany({ where: { id: { in: ids } } });
  await prisma.mentorCourse.deleteMany({ where: { id: { in: courses.map((c) => c.agentConfig?.mentorCourseId).filter((i): i is string => !!i) } } });
}

beforeAll(async () => {
  await removeCourses();
  const admin = await createUser({ role: 'Student', adminRole: 'SUPER_ADMIN' });
  const s = await createUser({ role: 'Student' });
  users.push(admin.id, s.id);
  student = { id: s.id, role: s.role, email: s.email };
  await setupCourse({ apply: true, publish: true, teacherEmail: admin.email });
  const course = await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn }, include: { agentConfig: true } });
  courseId = course.id;
  mentorCourseId = course.agentConfig!.mentorCourseId!;
  await prisma.courseEnrollment.create({ data: { userId: student.id, courseId } });
  enrollmentId = (await joinAgentCourse(student.id, courseId)).enrollmentId;

  const app = express();
  app.use(express.json());
  app.use('/api/courses', courseRoutes);
  app.use('/api/course-mentor/learn', courseMentorLearnRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const sv = app.listen(0, '127.0.0.1', () => resolve(sv));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await removeCourses();
  await prisma.mentorUsageDay.deleteMany({ where: { studentId: { in: users } } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});
beforeEach(() => {
  model.mockReset();
  model.mockResolvedValue({ summary: 'A solid lesson.', objectivesReached: [], strengths: [], struggles: [], nextSteps: [], engagement: 'medium' } as never);
});

const bearer = (u: { id: string; role: string; email: string }) => `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}`;
const lessonAt = (position: number) => prisma.mentorLesson.findFirstOrThrow({ where: { courseId: mentorCourseId, position } });
async function sessionWith(position: number, scores: Array<number | null>) {
  const lesson = await lessonAt(position);
  const session = await prisma.mentorLessonSession.upsert({ where: { enrollmentId_lessonId: { enrollmentId, lessonId: lesson.id } }, create: { enrollmentId, lessonId: lesson.id }, update: {} });
  for (const score of scores) await prisma.mentorTask.create({ data: { sessionId: session.id, type: 'QUIZ', content: { title: 'Q' }, answerKey: { modelAnswer: 'a', rubric: [] }, answer: score === null ? null : 'a', score, gradedAt: score === null ? null : new Date() } });
  return { session, lesson };
}
const done = (lessonId: string | null) => prisma.lessonProgress.count({ where: { userId: student.id, lessonId: lessonId!, completed: true } });
const aiCallsToday = async () => (await prisma.mentorUsageDay.findUnique({ where: { studentId_day: { studentId: student.id, day: utcDay() } } }))?.aiCalls ?? 0;

describe('a lesson is finished by reaching the pass bar - and a failed attempt costs nothing', () => {
  it('without any graded task the lesson stays open, no AI evaluation is paid for, nothing is counted', async () => {
    const { session, lesson } = await sessionWith(1, []);
    await expect(finishLessonSession(student.id, session.id)).rejects.toMatchObject({ status: 409, code: 'LESSON_NOT_PASSED' });
    expect(model).not.toHaveBeenCalled();
    expect(await aiCallsToday()).toBe(0);
    expect((await prisma.mentorLessonSession.findUniqueOrThrow({ where: { id: session.id } })).status).toBe('IN_PROGRESS');
    expect(await done(lesson.catalogLessonId)).toBe(0);
  });

  it('an average below 70 tells the learner where they stand and keeps the session open for more practice', async () => {
    const { session, lesson } = await sessionWith(1, [40, 70]); // 110 over at least 3 task slots = 37%
    await expect(finishLessonSession(student.id, session.id)).rejects.toThrow(/at least 70%.*now 37%.*more practice/);
    expect(model).not.toHaveBeenCalled();
    expect(await done(lesson.catalogLessonId)).toBe(0);
  });

  it('more graded practice lifts the average over the bar: the lesson is finished and counts in the catalog course (once, idempotently)', async () => {
    const { session, lesson } = await sessionWith(1, [100, 100]); // 40, 70 + 100, 100 -> average 77.5
    const finished = await finishLessonSession(student.id, session.id);
    expect(finished).toMatchObject({ status: 'COMPLETED', score: 77.5 });
    expect(await done(lesson.catalogLessonId)).toBe(1);
    expect(model).toHaveBeenCalledTimes(1);
    await finishLessonSession(student.id, session.id); // already finished: returns it, no second evaluation
    expect(model).toHaveBeenCalledTimes(1);
    expect(await prisma.lessonProgress.count({ where: { userId: student.id, lessonId: lesson.catalogLessonId! } })).toBe(1);
  });

  it('finishing an already finished lesson again repairs a lost catalog mark (a one-off failure never locks the learner out of the certificate)', async () => {
    const lesson = await lessonAt(1);
    await prisma.lessonProgress.deleteMany({ where: { userId: student.id, lessonId: lesson.catalogLessonId! } });
    expect(await done(lesson.catalogLessonId)).toBe(0);
    const calls = model.mock.calls.length;
    const session = await prisma.mentorLessonSession.findFirstOrThrow({ where: { enrollmentId, lessonId: lesson.id } });
    expect((await finishLessonSession(student.id, session.id)).status).toBe('COMPLETED');
    expect(await done(lesson.catalogLessonId)).toBe(1);
    expect(model.mock.calls.length).toBe(calls); // no second evaluation is paid for
  });

  it('a course without a pass bar behaves as before (a lesson can always be finished) and still counts', async () => {
    await prisma.courseAgentConfig.update({ where: { courseId }, data: { lessonPassScore: null } });
    const { session, lesson } = await sessionWith(2, []);
    expect((await finishLessonSession(student.id, session.id)).status).toBe('COMPLETED');
    expect(await done(lesson.catalogLessonId)).toBe(1);
    await prisma.courseAgentConfig.update({ where: { courseId }, data: { lessonPassScore: COURSE.lessonPassScore } });
  });
});

describe('the pass bar cannot be skipped', () => {
  it('one perfect answer is not a pass: the average counts at least 3 task slots', async () => {
    const { session, lesson } = await sessionWith(3, [100]);
    await expect(finishLessonSession(student.id, session.id)).rejects.toMatchObject({ status: 409, code: 'LESSON_NOT_PASSED' });
    expect(await done(lesson.catalogLessonId)).toBe(0);
    expect(model).not.toHaveBeenCalled();
  });

  it('every task is mandatory: an unanswered task counts as 0, so answering only the easy ones does not pass the lesson', async () => {
    const { session, lesson } = await sessionWith(6, [100, 100, null]); // (100 + 100 + 0) / 3 = 67%
    await expect(finishLessonSession(student.id, session.id)).rejects.toThrow(/at least 70%.*now 67%.*1 still open/);
    expect(model).not.toHaveBeenCalled();
    expect(await done(lesson.catalogLessonId)).toBe(0);
    await prisma.mentorTask.updateMany({ where: { sessionId: session.id, score: null }, data: { answer: 'a', score: 90, gradedAt: new Date() } }); // the open task gets answered
    expect((await finishLessonSession(student.id, session.id)).status).toBe('COMPLETED'); // (100 + 100 + 90) / 3 = 97%
    expect(await done(lesson.catalogLessonId)).toBe(1);
  });

  it('the catalog "lesson done" button cannot finish an AI-teacher lesson: only the AI teacher can', async () => {
    const lesson = await lessonAt(4);
    const tick = (completed: boolean) => fetch(`${base}/api/courses/lessons/${lesson.catalogLessonId}/progress`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: bearer(student) }, body: JSON.stringify({ completed }) });
    const refused = await tick(true);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'COMPLETE_WITH_AI_TEACHER' });
    expect(await done(lesson.catalogLessonId)).toBe(0);
    expect((await tick(false)).status).toBe(200); // un-ticking is harmless
  });

  it('a learner whose access to the course ended (no enrollment, pass or trial) is stopped by every AI-teacher endpoint, even with an old mentor enrollment', async () => {
    const outsider = await createUser({ role: 'Student' });
    users.push(outsider.id);
    const me = await prisma.mentorEnrollment.create({ data: { courseId: mentorCourseId, studentId: outsider.id } });
    const lesson = await lessonAt(5);
    const session = await prisma.mentorLessonSession.create({ data: { enrollmentId: me.id, lessonId: lesson.id } });
    await prisma.mentorTask.create({ data: { sessionId: session.id, type: 'QUIZ', content: { title: 'Q' }, answerKey: { modelAnswer: 'a', rubric: [] }, answer: 'a', score: 95, gradedAt: new Date() } });
    const denied = { status: 403, code: 'NOT_ENROLLED' };
    await expect(startLessonSession(outsider.id, mentorCourseId, (await lessonAt(6)).id, 'en')).rejects.toMatchObject(denied);
    await expect(getLessonSession(outsider.id, session.id)).rejects.toMatchObject(denied);
    await expect(getMyCourse(outsider.id, mentorCourseId)).rejects.toMatchObject(denied); // not even the lesson list
    await expect(sendStudentMessage(outsider.id, session.id, 'Hello')).rejects.toMatchObject(denied);
    await expect(generateTasks(outsider.id, session.id, { homework: false })).rejects.toMatchObject(denied);
    await expect(finishLessonSession(outsider.id, session.id)).rejects.toMatchObject(denied);
    expect(model).not.toHaveBeenCalled(); // nothing was paid for
    expect(await prisma.lessonProgress.count({ where: { userId: outsider.id } })).toBe(0);

    await prisma.courseEnrollment.create({ data: { userId: outsider.id, courseId } }); // access (re)granted: the same session works again
    expect((await getLessonSession(outsider.id, session.id)).id).toBe(session.id);
    expect((await getMyCourse(outsider.id, mentorCourseId)).lessons).toHaveLength(LESSON_COUNT);
  });
});

describe('course staff use the AI teacher without enrolling', () => {
  it('a SuperAdmin (role only), the course instructor and the mentor course teacher open the lessons; nobody else does', async () => {
    const [superAdmin, instructor, teacher] = await Promise.all([createUser({ role: 'SuperAdmin' }), createUser({ role: 'Mentor' }), createUser({ role: 'Mentor' })]);
    users.push(superAdmin.id, instructor.id, teacher.id);
    const before = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { instructorId: true } });
    const mentorBefore = await prisma.mentorCourse.findUniqueOrThrow({ where: { id: mentorCourseId }, select: { teacherId: true } });
    // Without the staff link the two mentors are ordinary learners: refused.
    await expect(assertCatalogCourseAccess(instructor.id, courseId)).rejects.toMatchObject({ status: 403, code: 'NOT_ENROLLED' });
    await expect(assertCatalogCourseAccess(teacher.id, courseId)).rejects.toMatchObject({ status: 403, code: 'NOT_ENROLLED' });
    await prisma.course.update({ where: { id: courseId }, data: { instructorId: instructor.id } });
    await prisma.mentorCourse.update({ where: { id: mentorCourseId }, data: { teacherId: teacher.id } });
    try {
      for (const u of [superAdmin, instructor, teacher]) {
        await expect(assertCatalogCourseAccess(u.id, courseId)).resolves.toBeUndefined();
        await joinAgentCourse(u.id, courseId);
        expect((await getMyCourse(u.id, mentorCourseId)).lessons).toHaveLength(LESSON_COUNT);
      }
      // A mentor who lost the Mentor role (or an ex-admin left as teacher) keeps no free access.
      await prisma.user.update({ where: { id: teacher.id }, data: { role: 'Student' } });
      await expect(assertCatalogCourseAccess(teacher.id, courseId)).rejects.toMatchObject({ status: 403, code: 'NOT_ENROLLED' });
    } finally {
      await prisma.course.update({ where: { id: courseId }, data: { instructorId: before.instructorId } });
      await prisma.mentorCourse.update({ where: { id: mentorCourseId }, data: { teacherId: mentorBefore.teacherId } });
    }
  });

  it('the instructor of an ordinary (not AI-led) course gets no free AI: any Mentor can create a draft course of their own', async () => {
    const mentor = await createUser({ role: 'Mentor' });
    users.push(mentor.id);
    const own = await prisma.course.create({ data: { title: 'Business English (own draft)', description: 'x', category: 'Languages', lessons: [], originalPrice: 0, instructorId: mentor.id } });
    try {
      await expect(assertCatalogCourseAccess(mentor.id, own.id)).rejects.toMatchObject({ status: 403, code: 'NOT_ENROLLED', details: { courseId: own.id } });
    } finally {
      await prisma.course.delete({ where: { id: own.id } });
    }
  });

  it('a learner without access is told which catalog course to enroll in (the page links to it)', async () => {
    const outsider = await createUser({ role: 'Student' });
    users.push(outsider.id);
    await prisma.mentorEnrollment.create({ data: { courseId: mentorCourseId, studentId: outsider.id } });
    const res = await fetch(`${base}/api/course-mentor/learn/courses/${mentorCourseId}`, { headers: { Authorization: bearer({ id: outsider.id, role: outsider.role, email: outsider.email }) } });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: 'NOT_ENROLLED', message: 'Enroll in this course to use the AI teacher.', courseId });
  });
});

describe('the course closes at the learner\'s own speed', () => {
  const certificate = () => fetch(`${base}/api/courses/${courseId}/certificate`, { headers: { Authorization: bearer(student) } });

  it('every lesson is open from day one: no lesson is dated in the future', async () => {
    expect(await prisma.mentorLesson.count({ where: { courseId: mentorCourseId, date: { gt: new Date() } } })).toBe(0);
  });

  it('no certificate while a lesson is missing; after the last one (in any order) the certificate is issued', async () => {
    expect((await certificate()).status).toBe(400); // 2 of 15 lessons so far
    expect(await prisma.courseCertificate.count({ where: { userId: student.id } })).toBe(0);

    // Back to front: nothing forces the order, only the work counts.
    for (let position = LESSON_COUNT; position >= 3; position--) {
      const { session } = await sessionWith(position, [90, 80, 85]);
      await finishLessonSession(student.id, session.id);
      if (position > 3) expect((await certificate()).status).toBe(400);
    }
    expect(await prisma.lessonProgress.count({ where: { userId: student.id, completed: true, lesson: { section: { courseId } } } })).toBe(LESSON_COUNT);

    const res = await certificate();
    expect(res.status).not.toBe(400); // the 100% gate is open (what follows is the PDF)
    expect(await prisma.courseCertificate.count({ where: { userId: student.id, courseId } })).toBe(1);
  }, 120_000);
});
