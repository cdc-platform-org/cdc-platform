// The course AI mentor spends credits only on the conversation, and only for holders of the paid AI tools pass:
// a normal turn costs 1 credit, a gpt-4o turn 4, no answer means no charge, and when the credits are short the
// mentor stops (CREDITS_EXHAUSTED) or falls back to the small model for the escalated part. Lessons stay open.
// Real database and the seeded AI Business English course; only the two chat models are faked.
import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { AI_TOOL_PAYMENT_NOTE } from '../../../config/aiToolSubscriptions';
import { COURSE } from '../../../data/aiBusinessEnglish/course';
import { setupCourse } from '../../aiBusinessEnglish/courseSetup';
import { chatWithMain, chatWithMini } from '../../courseMentorAgent/mentorModels';
import { sendStudentMessage } from '../../courseMentorAgent/lessonRunner';
import { CourseMentorError } from '../../courseMentorAgent/types';
import { getCreditStatus } from '../../aiCredits/creditService';
import { joinAgentCourse } from '../access';

jest.mock('../../courseMentorAgent/mentorModels', () => ({ ...jest.requireActual('../../courseMentorAgent/mentorModels'), chatWithMini: jest.fn(), chatWithMain: jest.fn() }));
const mini = jest.mocked(chatWithMini);
const main = jest.mocked(chatWithMain);

const users: string[] = [];
let sessionOf: (studentId: string) => Promise<string>;
let courseId = '';
let mentorCourseId = '';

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
  users.push(admin.id);
  await setupCourse({ apply: true, publish: true, teacherEmail: admin.email });
  const course = await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn }, include: { agentConfig: true } });
  courseId = course.id;
  mentorCourseId = course.agentConfig!.mentorCourseId!;
  sessionOf = async (studentId) => {
    await prisma.courseEnrollment.create({ data: { userId: studentId, courseId } });
    const { enrollmentId } = await joinAgentCourse(studentId, courseId);
    const lesson = await prisma.mentorLesson.findFirstOrThrow({ where: { courseId: mentorCourseId, position: 1 } });
    const session = await prisma.mentorLessonSession.create({ data: { enrollmentId, lessonId: lesson.id } });
    return session.id;
  };
});
afterAll(async () => {
  await removeCourses();
  await prisma.mentorUsageDay.deleteMany({ where: { studentId: { in: users } } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});
beforeEach(() => {
  mini.mockReset();
  main.mockReset();
  mini.mockResolvedValue('A short answer.');
  main.mockResolvedValue('A careful answer.');
});

async function student(withPass: boolean) {
  const u = await createUser({ role: 'Student' });
  users.push(u.id);
  if (withPass) {
    await prisma.accessGrant.create({ data: { userId: u.id, resourceType: 'DIGITAL_TOOL', resourceId: 'educator-hub', startsAt: new Date(Date.now() - 1000), expiresAt: new Date(Date.now() + 30 * 86_400_000), note: `${AI_TOOL_PAYMENT_NOTE}m-${u.id}`, createdById: u.id } });
  }
  return u.id;
}
const hardQuestion = 'I do not understand this at all. '.repeat(30); // long enough to be answered by gpt-4o
const used = async (id: string) => (await getCreditStatus(id)).monthlyUsed;

it('a normal turn costs 1 credit, a gpt-4o turn 4, and a student without the pass is not metered', async () => {
  const paid = await student(true);
  const session = await sessionOf(paid);
  const first = await sendStudentMessage(paid, session, 'What does "invoice" mean?');
  expect(first.escalated).toBe(false);
  expect(await used(paid)).toBe(1);
  const second = await sendStudentMessage(paid, session, hardQuestion);
  expect(second.escalated).toBe(true);
  expect(await used(paid)).toBe(1 + 4);

  const free = await student(false);
  const freeSession = await sessionOf(free);
  await sendStudentMessage(free, freeSession, hardQuestion);
  expect(await prisma.aiCreditLedger.count({ where: { userId: free } })).toBe(0);
});

it('no answer means no charge', async () => {
  const paid = await student(true);
  const session = await sessionOf(paid);
  mini.mockRejectedValueOnce(new Error('provider down'));
  await expect(sendStudentMessage(paid, session, 'Hello?')).rejects.toThrow('provider down');
  expect(await used(paid)).toBe(0);
});

it('a failure after the escalation spend gives every credit taken back', async () => {
  const paid = await student(true);
  const session = await sessionOf(paid);
  main.mockRejectedValueOnce(new Error('gpt-4o down'));
  await expect(sendStudentMessage(paid, session, hardQuestion)).rejects.toThrow('gpt-4o down');
  expect(await used(paid)).toBe(0); // the 1 for the message and the 3 for the bigger model are both back
});

it('out of credits: the mentor stops with CREDITS_EXHAUSTED; short only for the escalation: the small model answers', async () => {
  const paid = await student(true);
  const session = await sessionOf(paid);
  const period = await prisma.accessGrant.findFirstOrThrow({ where: { userId: paid } });
  await prisma.aiCreditLedger.create({ data: { userId: paid, kind: 'SPEND', credits: 78, fromAllowance: 78, fromTopup: 0, periodKey: period.id } }); // 2 of 80 left this period
  const answered = await sendStudentMessage(paid, session, hardQuestion); // 1 for the message, 3 more for gpt-4o are not there
  expect(answered.escalated).toBe(false);
  expect(main).not.toHaveBeenCalled();
  expect(await used(paid)).toBe(79);

  await sendStudentMessage(paid, session, 'One more?'); // the last credit
  const err = await sendStudentMessage(paid, session, 'And another?').catch((e) => e);
  expect(err).toBeInstanceOf(CourseMentorError);
  expect(err).toMatchObject({ status: 429, code: 'CREDITS_EXHAUSTED' });
  expect(await used(paid)).toBe(80);
});
