// Trainer-proposed live trainings/workshops: create -> admin review ->
// published, the single trainer/mentor status, and the auto-created AI
// mentor that answers in the student's site language.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import trainerWorkspaceRouter from '../trainerWorkspace';
import adminLiveTrainingsRouter from '../admin/adminLiveTrainings';
import adminRouter from '../admin/admin';
import adminTrainersRouter from '../admin/adminTrainers';
import iakoRouter from '../iako';
import { errorHandler } from '../../middleware/errorHandler';
import { callTextModel, isAiAgentConfigured } from '../../services/ai/aiAgentService';

jest.mock('../../services/ai/aiAgentService', () => ({
  callTextModel: jest.fn(), isAiAgentConfigured: jest.fn(),
  AiAgentError: class AiAgentError extends Error { constructor(public status: number, message: string) { super(message); } },
}));
jest.mock('../../services/account/auditLogService', () => ({ logAdminAction: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../services/integrations/imageStorage', () => ({ uploadImage: jest.fn().mockResolvedValue('https://cdn.example.test/live-training-thumbnails/x.png') }));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let requestNumber = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/trainer', trainerWorkspaceRouter);
  app.use('/admin/live-trainings', adminLiveTrainingsRouter);
  app.use('/admin/trainers', adminTrainersRouter);
  app.use('/admin', adminRouter);
  app.use('/iako', iakoRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  jest.mocked(isAiAgentConfigured).mockReturnValue(true);
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((e) => e ? reject(e) : resolve()));
  await prisma.$disconnect();
});

function token(user: User) {
  return jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
}
function request(path: string, user: User, method = 'GET', body?: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.7.${++requestNumber % 250}`, Authorization: `Bearer ${token(user)}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
async function data<T>(response: Response): Promise<T> { return (await response.json() as { data: T }).data; }

const validTraining = {
  title: 'Brand identity workshop', description: 'Hands-on logo and brand identity workshop for beginners.',
  category: 'Design', format: 'WORKSHOP', language: 'GEORGIAN', price: 4900, priceType: 'TOTAL',
  scheduledAt: '2026-12-10T15:00:00.000Z', maxCapacity: 25, meetingUrl: 'https://meet.example.test/abc',
};

async function trainer() {
  const user = await createUser({ role: 'Mentor' });
  await prisma.trainerProfile.create({ data: { userId: user.id } });
  return user;
}

describe('trainer-proposed live trainings', () => {
  it('creates an unpublished, pending training with the trainer assigned and an AI mentor', async () => {
    const user = await trainer();
    const response = await request('/trainer/live-trainings', user, 'POST', validTraining);
    expect(response.status).toBe(201);
    const created = await data<{ id: string; published: boolean; reviewStatus: string; format: string }>(response);
    expect(created).toMatchObject({ published: false, reviewStatus: 'PENDING_REVIEW', format: 'WORKSHOP' });
    const mine = await data<Array<{ id: string }>>(await request('/trainer/live-trainings', user));
    expect(mine.map((t) => t.id)).toContain(created.id);
    await new Promise((r) => setTimeout(r, 200)); // mentor setup is fire-and-forget
    const assignment = await prisma.iakoProfileAssignment.findUnique({ where: { liveTrainingId: created.id }, include: { profile: true } });
    expect(assignment?.profile.generalMentor).toBe(true);
    expect(assignment?.profile.inScope).toContain('Brand identity workshop');
  });

  it('rejects a non-trainer', async () => {
    const student = await createUser();
    expect((await request('/trainer/live-trainings', student, 'POST', validTraining)).status).toBe(403);
  });

  it('runs the review loop: revision -> resubmit -> approve publishes; approved content is locked', async () => {
    const user = await trainer();
    const admin = await createUser({ adminRole: 'MANAGER' });
    const created = await data<{ id: string }>(await request('/trainer/live-trainings', user, 'POST', validTraining));

    expect((await request(`/admin/live-trainings/${created.id}/review`, admin, 'POST', { action: 'REQUEST_REVISION' })).status).toBe(400);
    const revised = await data<{ reviewStatus: string; reviewNote: string }>(await request(`/admin/live-trainings/${created.id}/review`, admin, 'POST', { action: 'REQUEST_REVISION', note: 'Lower the price' }));
    expect(revised).toMatchObject({ reviewStatus: 'NEEDS_REVISION', reviewNote: 'Lower the price' });

    expect((await request(`/trainer/live-trainings/${created.id}`, user, 'PUT', { price: 2900 })).status).toBe(200);
    expect((await data<{ reviewStatus: string }>(await request(`/trainer/live-trainings/${created.id}/submit`, user, 'POST'))).reviewStatus).toBe('PENDING_REVIEW');

    const approved = await data<{ published: boolean; reviewStatus: string }>(await request(`/admin/live-trainings/${created.id}/review`, admin, 'POST', { action: 'APPROVE' }));
    expect(approved).toMatchObject({ published: true, reviewStatus: 'APPROVED' });

    expect((await request(`/trainer/live-trainings/${created.id}`, user, 'PUT', { price: 100 })).status).toBe(409);
    expect((await request(`/trainer/live-trainings/${created.id}`, user, 'PUT', { scheduledAt: '2026-12-11T15:00:00.000Z' })).status).toBe(200);
  });

  it('never lets one trainer edit another trainer’s training', async () => {
    const [a, b] = await Promise.all([trainer(), trainer()]);
    const created = await data<{ id: string }>(await request('/trainer/live-trainings', a, 'POST', validTraining));
    expect((await request(`/trainer/live-trainings/${created.id}`, b, 'PUT', { title: 'Hijacked title' })).status).toBe(404);
  });
});

describe('single trainer/mentor status', () => {
  it('granting the Mentor role enables the trainer workspace; removing it disables it', async () => {
    const admin = await createUser({ adminRole: 'MANAGER' });
    const user = await createUser();
    expect((await request(`/admin/users/${user.id}/role`, admin, 'PATCH', { role: 'Mentor' })).status).toBe(200);
    expect((await prisma.trainerProfile.findUnique({ where: { userId: user.id } }))?.active).toBe(true);
    const me = await data<{ isTrainer: boolean; canUploadCourses: boolean }>(await request('/trainer/me', user));
    expect(me).toMatchObject({ isTrainer: true, canUploadCourses: true });
    expect((await request(`/admin/users/${user.id}/role`, admin, 'PATCH', { role: 'Student' })).status).toBe(200);
    expect((await prisma.trainerProfile.findUnique({ where: { userId: user.id } }))?.active).toBe(false);
  });

  it('enabling a Student on the trainer roster also gives them the Mentor role', async () => {
    const admin = await createUser({ adminRole: 'MANAGER' });
    const user = await createUser();
    expect((await request('/admin/trainers', admin, 'POST', { userId: user.id })).status).toBe(201);
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.role).toBe('Mentor');
  });
});

describe('automatic AI mentor for every training', () => {
  it('provisions a mentor on first use for a training that has none, and replies in the student’s site language', async () => {
    const admin = await createUser({ role: 'SuperAdmin' });
    const student = await createUser();
    const training = await prisma.liveTraining.create({ data: {
      title: 'Business English for pitching', description: 'Pitch your startup in English with confidence.', category: 'Languages',
      scheduledAt: new Date('2026-12-01T12:00:00Z'), published: true, maxCapacity: 20,
    } });
    await prisma.liveTrainingEnrollment.create({ data: { liveTrainingId: training.id, userId: student.id } });
    expect(admin.id).toBeTruthy();

    const prompts: string[] = [];
    jest.mocked(callTextModel).mockImplementation(async (prompt: string) => {
      prompts.push(prompt);
      if (prompt.includes('strict scope classifier')) return JSON.stringify({ decision: 'IN_SCOPE' });
      if (prompt.includes('running project-context summary')) return JSON.stringify({ summary: 's' });
      return JSON.stringify({ response: 'Antwort' });
    });

    const assistants = await data<Array<{ resourceId: string }>>(await request('/iako/my-assistants', student));
    expect(assistants.map((a) => a.resourceId)).toContain(training.id);

    const form = new FormData();
    form.append('message', 'How do I open my pitch?');
    form.append('idempotencyKey', randomUUID());
    form.append('locale', 'de');
    const response = await fetch(`${baseUrl}/iako/live-training/${training.id}/chat`, { method: 'POST', headers: { Authorization: `Bearer ${token(student)}`, 'X-Forwarded-For': '198.18.8.1' }, body: form });
    expect(response.status).toBe(200);
    const main = prompts.find((p) => p.includes('{"response": string}'))!;
    expect(main).toContain('Respond in German');
    expect(main).toContain('expert mentor in the subject of this training');
    expect(main).not.toContain('full-stack developer/mentor');
  });
});
