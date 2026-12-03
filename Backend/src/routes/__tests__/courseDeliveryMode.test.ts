import 'express-async-errors';
import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import courseRoutes from '../courses';

let server: Server;
let baseUrl: string;
let adminToken: string;
const createdIds: string[] = [];

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/courses', courseRoutes);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    res.status(error.status || 500).json({ message: error.status ? error.message : 'Server error' });
  };
  app.use(errors);
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const admin = await createUser({ adminRole: 'SUPER_ADMIN' });
  adminToken = jwt.sign({ userId: admin.id, email: admin.email, role: admin.role }, JWT_SECRET);
});

afterAll(async () => {
  await prisma.course.deleteMany({ where: { id: { in: createdIds } } });
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

const base = {
  title: 'Delivery mode test course',
  description: 'A description that is comfortably longer than twenty characters.',
  category: 'Testing',
  originalPrice: 1000,
  lessons: [{ title: 'Lesson one', content: 'Lesson content here', durationMinutes: 1 }],
};

async function send(method: 'POST' | 'PUT', path: string, body: unknown) {
  const response = await fetch(`${baseUrl}/api/courses${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` }, body: JSON.stringify(body) });
  const json = (await response.json()) as any;
  if (json?.data?.id && !createdIds.includes(json.data.id)) createdIds.push(json.data.id);
  return { status: response.status, body: json };
}

describe('course delivery mode', () => {
  it('keeps every course a live workshop with its seat limit when the mode is not sent', async () => {
    const res = await send('POST', '', { ...base, maxCapacity: 25 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ deliveryMode: 'LIVE_WORKSHOP', maxCapacity: 25, proctoringEnabled: true, proctoringMaxWarnings: 3 });
  });

  it('makes an AI-agent course unlimited and stores its Focus Guard setting', async () => {
    const res = await send('POST', '', { ...base, deliveryMode: 'AI_AGENT_COURSE', maxCapacity: 25, proctoringEnabled: false, proctoringMaxWarnings: 5 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ deliveryMode: 'AI_AGENT_COURSE', maxCapacity: null, proctoringEnabled: false, proctoringMaxWarnings: 5 });
  });

  it('clears the seat limit when a live workshop is switched to an AI-agent course, and keeps it cleared on later edits', async () => {
    const created = await send('POST', '', { ...base, maxCapacity: 40 });
    const id = created.body.data.id as string;
    const switched = await send('PUT', `/${id}`, { deliveryMode: 'AI_AGENT_COURSE' });
    expect(switched.body.data).toMatchObject({ deliveryMode: 'AI_AGENT_COURSE', maxCapacity: null });
    const edited = await send('PUT', `/${id}`, { maxCapacity: 10, title: 'Renamed AI course' });
    expect(edited.body.data).toMatchObject({ title: 'Renamed AI course', maxCapacity: null });
  });

  it('leaves an untouched live workshop exactly as it was on an unrelated edit', async () => {
    const created = await send('POST', '', { ...base, maxCapacity: 12 });
    const edited = await send('PUT', `/${created.body.data.id}`, { title: 'Still a live workshop' });
    expect(edited.body.data).toMatchObject({ deliveryMode: 'LIVE_WORKSHOP', maxCapacity: 12 });
  });

  it('rejects an unknown mode and an out-of-range warning limit', async () => {
    expect((await send('POST', '', { ...base, deliveryMode: 'WEBINAR' })).status).toBe(400);
    expect((await send('POST', '', { ...base, deliveryMode: 'AI_AGENT_COURSE', proctoringMaxWarnings: 0 })).status).toBe(400);
    expect((await send('POST', '', { ...base, deliveryMode: 'AI_AGENT_COURSE', proctoringMaxWarnings: 11 })).status).toBe(400);
  });
});
