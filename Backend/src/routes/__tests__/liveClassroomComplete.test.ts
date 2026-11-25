// Live classroom completeness: chat, automatic attendance, persistent screen
// snapshots, trainer guide days / final exam / completion with automatic
// certificate, and the student's view of exam + certificate.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import trainerWorkspaceRouter from '../trainerWorkspace';
import liveClassroomRouter from '../liveClassroom';
import liveTrainingsRouter from '../liveTrainings';
import examCertificateRouter from '../courses/examAndCertificates';
import { errorHandler } from '../../middleware/errorHandler';
import { recordClassroomPresence, attendanceDay } from '../../services/liveClassroomService';

jest.mock('../../services/account/auditLogService', () => ({ logAdminAction: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../services/learning/graduateStatusService', () => ({ grantGraduateStatus: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../services/learning/certificateService', () => ({
  ...jest.requireActual('../../services/learning/certificateService'),
  generateCertificatePdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4 test')),
}));
jest.mock('../../services/integrations/emailService', () => ({
  ...jest.requireActual('../../services/integrations/emailService'),
  sendCertificateEmail: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../services/exams/examProctoringService', () => ({
  ...jest.requireActual('../../services/exams/examProctoringService'),
  isExamProctoringConfigured: jest.fn().mockReturnValue(true),
  generateExamQuestions: jest.fn().mockResolvedValue([
    { order: 1, type: 'MCQ', question: 'What is a logo?', options: { A: 'a', B: 'b', C: 'c', D: 'd' }, correctAnswer: 'A', explanation: 'Because.' },
  ]),
}));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let ip = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));
  app.use('/trainer', trainerWorkspaceRouter);
  app.use('/live-classroom', liveClassroomRouter);
  app.use('/live-trainings', liveTrainingsRouter);
  app.use('/courses', examCertificateRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((e) => e ? reject(e) : resolve()));
  await prisma.$disconnect();
});

function request(path: string, user: User | null, method = 'GET', body?: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.9.${++ip % 250}`,
      ...(user ? { Authorization: `Bearer ${jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
async function data<T>(response: Response): Promise<T> { return (await response.json() as { data: T }).data; }

async function setup(opts: { startsInHours?: number } = {}) {
  const trainer = await createUser({ role: 'Mentor' });
  const profile = await prisma.trainerProfile.create({ data: { userId: trainer.id } });
  const start = new Date(Date.now() + (opts.startsInHours ?? 0) * 3600_000);
  const training = await prisma.liveTraining.create({ data: {
    title: 'Brand identity workshop', description: 'Hands-on brand identity workshop.', category: 'Design',
    scheduledAt: start, startDate: start, published: true, maxCapacity: 20, meetingUrl: 'https://meet.example.test/room',
  } });
  await prisma.liveTrainingTrainerAssignment.create({ data: { trainerProfileId: profile.id, liveTrainingId: training.id, assignedById: trainer.id } });
  const student = await createUser();
  const enrollment = await prisma.liveTrainingEnrollment.create({ data: { liveTrainingId: training.id, userId: student.id } });
  return { trainer, training, student, enrollment };
}

const SNAPSHOT = `data:image/jpeg;base64,${Buffer.from('fake-jpeg-bytes').toString('base64')}`;

describe('live classroom', () => {
  it('chat: enrolled students and the trainer talk, outsiders cannot, the trainer can hide a message', async () => {
    const { trainer, training, student } = await setup();
    const outsider = await createUser();
    const posted = await request(`/live-classroom/${training.id}/messages`, student, 'POST', { body: 'Hello, can you hear me?' });
    expect(posted.status).toBe(201);
    const message = await data<{ id: string; isTrainer: boolean }>(posted);
    expect(message.isTrainer).toBe(false);
    expect((await request(`/live-classroom/${training.id}/messages`, student, 'POST', { body: 'again' })).status).toBe(429);
    const reply = await data<{ isTrainer: boolean }>(await request(`/live-classroom/${training.id}/messages`, trainer, 'POST', { body: 'Yes, loud and clear.' }));
    expect(reply.isTrainer).toBe(true);
    expect((await request(`/live-classroom/${training.id}/messages`, outsider, 'POST', { body: 'let me in' })).status).toBe(403);
    expect((await request(`/live-classroom/${training.id}/messages`, student, 'POST', { body: '   ' })).status).toBe(400);

    expect((await request(`/live-classroom/${training.id}/messages/${message.id}`, student, 'DELETE')).status).toBe(403);
    expect((await request(`/live-classroom/${training.id}/messages/${message.id}`, trainer, 'DELETE')).status).toBe(204);
    const list = await data<Array<{ id: string; body: string }>>(await request(`/live-classroom/${training.id}/messages`, student));
    expect(list.map((m) => m.body)).toEqual(['Yes, loud and clear.']);
  });

  it('keeps shared screens in the database and only the trainer sees everyone', async () => {
    const { trainer, training, student } = await setup();
    expect((await request(`/live-classroom/${training.id}/screen-frame`, student, 'POST', { imageDataUrl: 'https://evil.example/x.png' })).status).toBe(400);
    expect((await request(`/live-classroom/${training.id}/screen-frame`, student, 'POST', { imageDataUrl: SNAPSHOT, studentName: 'Nino' })).status).toBe(200);
    expect(await prisma.liveClassroomScreenFrame.count({ where: { trainingId: training.id } })).toBe(1);
    const state = await (await request(`/live-classroom/${training.id}/screens`, trainer)).json() as { screens: Array<{ studentName: string }>; canManage: boolean };
    expect(state).toMatchObject({ canManage: true, screens: [{ studentName: 'Nino' }] });
    expect((await request(`/live-classroom/${training.id}/screen-frame`, student, 'DELETE')).status).toBe(200);
    expect(await prisma.liveClassroomScreenFrame.count({ where: { trainingId: training.id } })).toBe(0);
  });

  it('room info: trainer always gets the meeting link, a student only inside the time window', async () => {
    const later = await setup({ startsInHours: 48 });
    expect((await data<{ meetingUrl: string | null }>(await request(`/live-classroom/${later.training.id}/info`, later.student))).meetingUrl).toBeNull();
    expect((await data<{ meetingUrl: string | null; canManage: boolean }>(await request(`/live-classroom/${later.training.id}/info`, later.trainer)))).toMatchObject({ meetingUrl: 'https://meet.example.test/room', canManage: true });
    const now = await setup({ startsInHours: 0 });
    expect((await data<{ meetingUrl: string | null }>(await request(`/live-classroom/${now.training.id}/info`, now.student))).meetingUrl).toBe('https://meet.example.test/room');
  });

  it('records attendance automatically from heartbeats and ignores long gaps', async () => {
    const { trainer, training, student } = await setup();
    const t0 = new Date('2026-12-10T11:00:00Z');
    await recordClassroomPresence(training.id, student.id, t0);
    await recordClassroomPresence(training.id, student.id, new Date(t0.getTime() + 60_000));
    await recordClassroomPresence(training.id, student.id, new Date(t0.getTime() + 120_000));
    // Laptop asleep for 20 minutes: not counted.
    const row = await recordClassroomPresence(training.id, student.id, new Date(t0.getTime() + 21 * 60_000));
    expect(row.minutesPresent).toBe(2);
    expect(attendanceDay(t0).toISOString().slice(0, 10)).toBe('2026-12-10');

    // Trainers are never counted; students are, through the route.
    expect(await data<{ counted: boolean }>(await request(`/live-classroom/${training.id}/presence`, trainer, 'POST'))).toMatchObject({ counted: false });
    expect(await data<{ counted: boolean }>(await request(`/live-classroom/${training.id}/presence`, student, 'POST'))).toMatchObject({ counted: true });

    const grid = await data<{ dates: string[]; students: Array<{ userId: string; daysPresent: number }> }>(await request(`/trainer/live-trainings/${training.id}/attendance`, trainer));
    expect(grid.dates).toContain('2026-12-10');
    expect(grid.students.find((s) => s.userId === student.id)?.daysPresent).toBeGreaterThanOrEqual(1);

    const marked = await data<{ present: boolean; manual: boolean }>(await request(`/trainer/live-trainings/${training.id}/attendance`, trainer, 'PUT', { userId: student.id, date: '2026-12-11', present: true }));
    expect(marked).toMatchObject({ present: true, manual: true });
  });
});

describe('trainer cohort tools', () => {
  it('appends a guide day with the next number and only removes unused drafts', async () => {
    const { trainer, training } = await setup();
    const first = await data<{ id: string; dayNumber: number }>(await request(`/trainer/live-trainings/${training.id}/guides/days`, trainer, 'POST', { title: 'Logo basics', summary: 'Shapes and meaning', dayNumber: 99 }));
    const second = await data<{ id: string; dayNumber: number }>(await request(`/trainer/live-trainings/${training.id}/guides/days`, trainer, 'POST', { title: 'Colour', summary: '', published: true }));
    expect([first.dayNumber, second.dayNumber]).toEqual([1, 2]);
    expect((await request(`/trainer/live-trainings/${training.id}/guides/days/${second.id}`, trainer, 'DELETE')).status).toBe(409);
    expect((await request(`/trainer/live-trainings/${training.id}/guides/days/${first.id}`, trainer, 'DELETE')).status).toBe(204);
  });

  it('creates a final exam the student sees, and blocks deleting it once taken', async () => {
    const { trainer, training, student } = await setup();
    const created = await request(`/trainer/live-trainings/${training.id}/exam-sessions`, trainer, 'POST', { title: 'Final exam', topic: 'Brand identity basics', mcqCount: 1, durationMinutes: 20 });
    expect(created.status).toBe(201);
    const exam = await data<{ id: string; candidateToken: string }>(created);

    const mine = await data<Array<{ liveTrainingId: string; finalExam: { token: string } | null }>>(await request('/live-trainings/mine', student));
    expect(mine.find((m) => m.liveTrainingId === training.id)?.finalExam?.token).toBe(exam.candidateToken);

    await prisma.examSubmission.create({ data: { examSessionId: exam.id, candidateName: 'S', candidateEmail: student.email, status: 'COMPLETED', totalScore: 88 } });
    expect((await request(`/trainer/live-trainings/${training.id}/exam-sessions/${exam.id}`, trainer, 'DELETE')).status).toBe(409);
    const detail = await data<{ submissions: Array<{ totalScore: number }>; rawContent?: string }>(await request(`/trainer/live-trainings/${training.id}/exam-sessions/${exam.id}`, trainer));
    expect(detail.submissions[0].totalScore).toBe(88);
    expect(detail.rawContent).toBeUndefined();
    const participants = await data<Array<{ userId: string; bestExamScore: number | null }>>(await request(`/trainer/live-trainings/${training.id}/participants`, trainer));
    expect(participants.find((p) => p.userId === student.id)?.bestExamScore).toBe(88);
    expect((await data<{ status: string }>(await request(`/trainer/live-trainings/${training.id}/exam-sessions/${exam.id}`, trainer, 'PATCH', { status: 'CLOSED' }))).status).toBe('CLOSED');
  });

  it('completing a student issues a verifiable certificate; another trainer cannot', async () => {
    const { trainer, training, student, enrollment } = await setup();
    const other = await setup();
    expect((await request(`/trainer/live-trainings/${training.id}/enrollments/${enrollment.id}/complete`, other.trainer, 'POST')).status).toBe(404);

    const done = await data<{ status: string; certificateCode: string }>(await request(`/trainer/live-trainings/${training.id}/enrollments/${enrollment.id}/complete`, trainer, 'POST'));
    expect(done.status).toBe('COMPLETED');
    expect(done.certificateCode).toMatch(/^CDC-CERT-\d{8}-[0-9A-F]{10}$/);
    expect((await prisma.liveTrainingCertificate.findUnique({ where: { verificationCode: done.certificateCode } }))?.emailSentAt).not.toBeNull();

    const verified = await data<{ courseTitle: string; instructorName: string }>(await request(`/courses/verify/${done.certificateCode}`, null));
    expect(verified).toMatchObject({ courseTitle: 'Brand identity workshop', instructorName: trainer.name });
    const pdf = await request(`/courses/certificates/download/${done.certificateCode}`, null);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toContain('application/pdf');

    const mine = await data<Array<{ liveTrainingId: string; certificateCode: string | null; finalExam: unknown }>>(await request('/live-trainings/mine', student));
    expect(mine.find((m) => m.liveTrainingId === training.id)).toMatchObject({ certificateCode: done.certificateCode, finalExam: null });
    expect((await request(`/trainer/live-trainings/${training.id}/enrollments/${enrollment.id}/complete`, trainer, 'POST')).status).toBe(400);
  });

  it('complete-all finishes every active seat with certificates', async () => {
    const { trainer, training } = await setup();
    const extra = await createUser();
    await prisma.liveTrainingEnrollment.create({ data: { liveTrainingId: training.id, userId: extra.id } });
    const result = await data<{ completedCount: number; certificateCount: number }>(await request(`/trainer/live-trainings/${training.id}/complete-all`, trainer, 'POST', {}));
    expect(result).toEqual({ completedCount: 2, certificateCount: 2 });
  });
});
