/**
 * Regression test (2026-11 Codex audit, P1): the public live-training list
 * and detail routes used to return the whole row, so meetingUrl /
 * classroomUrl / recordingUrl of a paid training were readable by anyone.
 * Now the list never carries them and the detail route only shows them to
 * someone allowed to join (see trainingLinksFor in routes/liveTrainings.ts).
 * Runs for real against the test DB.
 */
import 'express-async-errors';
import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import liveTrainingsRouter from '../liveTrainings';

jest.mock('../../services/integrations/emailService', () => ({
  sendLiveTrainingRegistrationEmail: jest.fn().mockResolvedValue(undefined),
  sendLiveTrainingEnrollmentEmail: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../services/integrations/whatsappService', () => ({
  sendRegistrationStatusWhatsApp: jest.fn().mockResolvedValue(undefined),
  formatWhatsAppDate: jest.fn().mockReturnValue('September 2026'),
}));

const LINKS = {
  meetingUrl: 'https://zoom.example/j/secret-meeting',
  classroomUrl: 'https://classroom.example/c/secret-class',
  recordingUrl: 'https://video.example/secret-recording',
};

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/live-trainings', liveTrainingsRouter);
  app.use(((error, _req, res, _next) => {
    res.status(500).json({ message: error.message });
  }) as ErrorRequestHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  await prisma.$disconnect();
});

// startOffsetMs: when the session starts relative to now (negative = already running).
async function createTraining(startOffsetMs: number) {
  const start = new Date(Date.now() + startOffsetMs);
  return prisma.liveTraining.create({
    data: {
      title: 'Links visibility test',
      description: 'A paid live training whose join links must stay private.',
      category: `links-test-${Math.random().toString(36).slice(2)}`,
      scheduledAt: start,
      startDate: start,
      endDate: new Date(start.getTime() + 2 * 60 * 60 * 1000),
      published: true,
      maxCapacity: 20,
      price: 30000,
      reviewNote: 'internal admin note',
      ...LINKS,
    },
  });
}

function tokenFor(user: { id: string; role: string; email: string }) {
  return jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
}

async function get(path: string, token?: string) {
  const res = await fetch(`${baseUrl}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: Record<string, unknown> | Record<string, unknown>[] }).data;
}

function expectNoLinks(training: Record<string, unknown>) {
  expect(training.meetingUrl ?? null).toBeNull();
  expect(training.classroomUrl ?? null).toBeNull();
  expect(training.recordingUrl ?? null).toBeNull();
  expect(training).not.toHaveProperty('reviewNote');
  expect(training).not.toHaveProperty('createdByUserId');
}

describe('live training join links', () => {
  it('the public list never returns links — anonymous or enrolled', async () => {
    const training = await createTraining(-10 * 60 * 1000); // running right now
    const student = await createUser();
    await prisma.liveTrainingEnrollment.create({ data: { userId: student.id, liveTrainingId: training.id } });

    for (const token of [undefined, tokenFor(student)]) {
      const list = (await get(`/live-trainings?category=${encodeURIComponent(training.category)}`, token)) as Record<string, unknown>[];
      expect(list).toHaveLength(1);
      expectNoLinks(list[0]);
      expect(JSON.stringify(list)).not.toContain('secret');
      // Still a usable public card.
      expect(list[0]).toMatchObject({ id: training.id, title: training.title, seatsRemaining: 19 });
    }
  });

  it('detail: anonymous and not-enrolled users get no links', async () => {
    const training = await createTraining(-10 * 60 * 1000);
    const outsider = await createUser();
    expectNoLinks((await get(`/live-trainings/${training.id}`)) as Record<string, unknown>);
    const asOutsider = (await get(`/live-trainings/${training.id}`, tokenFor(outsider))) as Record<string, unknown>;
    expectNoLinks(asOutsider);
    expect(asOutsider.isEnrolled).toBe(false);
  });

  it('detail: an active enrollee sees meeting links only inside the time window', async () => {
    const running = await createTraining(-10 * 60 * 1000);
    const nextWeek = await createTraining(7 * 24 * 60 * 60 * 1000);
    const student = await createUser();
    await prisma.liveTrainingEnrollment.createMany({
      data: [{ userId: student.id, liveTrainingId: running.id }, { userId: student.id, liveTrainingId: nextWeek.id }],
    });

    const now = (await get(`/live-trainings/${running.id}`, tokenFor(student))) as Record<string, unknown>;
    expect(now).toMatchObject({ isEnrolled: true, ...LINKS });

    const early = (await get(`/live-trainings/${nextWeek.id}`, tokenFor(student))) as Record<string, unknown>;
    expect(early.isEnrolled).toBe(true);
    expect(early.meetingUrl).toBeNull();
    expect(early.classroomUrl).toBeNull();
  });

  it('detail: a cancelled enrollment sees nothing; a completed one keeps only the recording', async () => {
    const training = await createTraining(-10 * 60 * 1000);
    const cancelled = await createUser();
    const finished = await createUser();
    await prisma.liveTrainingEnrollment.createMany({
      data: [
        { userId: cancelled.id, liveTrainingId: training.id, status: 'CANCELLED' },
        { userId: finished.id, liveTrainingId: training.id, status: 'COMPLETED' },
      ],
    });
    expectNoLinks((await get(`/live-trainings/${training.id}`, tokenFor(cancelled))) as Record<string, unknown>);
    expect(await get(`/live-trainings/${training.id}`, tokenFor(finished))).toMatchObject({
      meetingUrl: null, classroomUrl: null, recordingUrl: LINKS.recordingUrl,
    });
  });

  it('detail: the admin team and the assigned trainer always see the links', async () => {
    const training = await createTraining(7 * 24 * 60 * 60 * 1000);
    const admin = await createUser({ adminRole: 'MANAGER' });
    const trainerUser = await createUser();
    const profile = await prisma.trainerProfile.create({ data: { userId: trainerUser.id } });
    await prisma.liveTrainingTrainerAssignment.create({ data: { trainerProfileId: profile.id, liveTrainingId: training.id } });

    expect(await get(`/live-trainings/${training.id}`, tokenFor(admin))).toMatchObject(LINKS);
    expect(await get(`/live-trainings/${training.id}`, tokenFor(trainerUser))).toMatchObject(LINKS);
  });
});
