// The whole agent-recording path over HTTP: admin asks -> the recorder job claims, uploads, finishes -> admin publishes -> the
// public player serves it. Shared test database (the SiteContent rows touched are restored); storage, the video probe and the
// Azure start are mocked.
import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';

jest.mock('../../services/integrations/imageStorage', () => ({
  uploadImage: jest.fn(async ({ filename }: { filename: string }) => `https://cdn.test/video-tutorials/${filename}`),
}));
jest.mock('../../services/learning/lessonVideoRender', () => ({ probeDurationSeconds: jest.fn(async () => 41.6) }));
jest.mock('../../services/videoTutorials/recorderLauncher', () => ({
  isRecorderConfigured: () => true,
  startRecorderExecution: jest.fn(async () => 'started'),
}));
// eslint-disable-next-line import/first
import adminVideoTutorials from '../admin/adminVideoTutorials';
// eslint-disable-next-line import/first
import recorderWorker from '../tutorialRecorderWorker';
// eslint-disable-next-line import/first
import publicVideoTutorials from '../videoTutorialsPublic';
// eslint-disable-next-line import/first
import { customKey, saveCustomItem } from '../../services/videoTutorials/customItems';

const PAGES = ['video-tutorials-recorder', 'video-tutorials-agent', 'video-tutorials-custom'];
const KEY = 'w'.repeat(48);
let server: Server;
let url: string;
let adminToken: string;
let memberToken: string;
let itemKey: string;
let originals: Awaited<ReturnType<typeof prisma.siteContent.findMany>>;

beforeAll(async () => {
  process.env.TUTORIAL_RECORDER_WORKER_KEY = KEY;
  originals = await prisma.siteContent.findMany({ where: { page: { in: PAGES } } });
  await prisma.siteContent.deleteMany({ where: { page: 'video-tutorials-recorder' } });
  const admin = await createUser({ adminRole: 'MANAGER' });
  const member = await createUser();
  const token = (user: typeof admin) => jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '5m' });
  adminToken = token(admin); memberToken = token(member);
  itemKey = customKey((await saveCustomItem({ title: { ka: 'AIA ტური', en: 'AIA tour' }, description: { ka: 'ტესტი', en: 'test' } }))!.id);
  const app = express(); app.use(express.json());
  app.use('/api/admin/video-tutorials', adminVideoTutorials);
  app.use('/api/video-tutorials/recorder', recorderWorker);
  app.use('/api/public/video-tutorials', publicVideoTutorials);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  delete process.env.TUTORIAL_RECORDER_WORKER_KEY;
  await prisma.siteContent.deleteMany({ where: { page: { in: PAGES } } });
  for (const o of originals) await prisma.siteContent.create({ data: { ...o, content: o.content === null ? Prisma.JsonNull : (o.content as Prisma.InputJsonValue) } });
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

const admin = (path: string, body?: unknown, token = adminToken) => fetch(`${url}/api/admin/video-tutorials/recorder${path}`, {
  method: body === undefined ? 'GET' : 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const worker = (path: string, body?: FormData | object, key = KEY) => fetch(`${url}/api/video-tutorials/recorder${path}`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${key}`, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
  body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
});
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(64)]);
const upload = (language: string) => {
  const form = new FormData();
  form.append('language', language);
  form.append('video', new Blob([mp4]), 'v.mp4');
  form.append('srt', new Blob(['1\n00:00:00,000 --> 00:00:02,000\nგამარჯობა\n']), 's.srt');
  return form;
};

it('admins only; the worker side needs the key', async () => {
  expect((await admin('/storyboards', undefined, '')).status).toBe(401);
  expect((await admin('/storyboards', undefined, memberToken)).status).toBe(403);
  expect((await worker('/claim', undefined, 'x'.repeat(48))).status).toBe(401);
  expect((await fetch(`${url}/api/video-tutorials/recorder/claim`, { method: 'POST' })).status).toBe(401);
});

it('rejects an unknown script, an unknown item and an unknown language', async () => {
  expect((await admin('/jobs', { itemKey, storyboard: 'evil', languages: ['ka'] })).status).toBe(400);
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['xx'] })).status).toBe(400);
  expect((await admin('/jobs', { itemKey: 'custom:0123456789', storyboard: 'aia', languages: ['ka'] })).status).toBe(404);
});

it('records, keeps the result private until the admin publishes it', async () => {
  const created = await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'] });
  expect(created.status).toBe(202);
  const { data: { job } } = await created.json() as { data: { job: { id: string; launch: string } } };
  expect(job.launch).toBe('started');
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'] })).status).toBe(409);

  const claim = await worker('/claim');
  expect(claim.status).toBe(200);
  expect(await claim.json()).toEqual({ job: { id: job.id, storyboard: 'aia', languages: ['ka'] } });
  expect((await worker('/claim')).status).toBe(204);

  expect((await worker(`/jobs/${job.id}/results`, upload('en'))).status).toBe(409);
  expect((await worker(`/jobs/${job.id}/results`, upload('ka'))).status).toBe(201);
  expect((await worker(`/jobs/${job.id}/finish`, { ok: true })).status).toBe(200);

  // Not public yet.
  expect((await fetch(`${url}/api/public/video-tutorials/${itemKey}?lang=ka`)).status).toBe(404);
  const listed = await (await admin(`/jobs?itemKey=${encodeURIComponent(itemKey)}`)).json() as { data: { jobs: Array<{ status: string; results: { ka?: { seconds: number } } }> } };
  expect(listed.data.jobs[0].status).toBe('review');
  expect(listed.data.jobs[0].results.ka?.seconds).toBe(42);

  expect((await admin(`/jobs/${job.id}/publish`, { language: 'en' })).status).toBe(409);
  expect((await admin(`/jobs/${job.id}/publish`, { language: 'ka' })).status).toBe(200);
  const pub = await (await fetch(`${url}/api/public/video-tutorials/${itemKey}?lang=ka`)).json() as { data: { mp4Url: string; seconds: number } };
  expect(pub.data.mp4Url).toMatch(/^https:\/\/cdn\.test\/video-tutorials\/tutorial-ka-.+\.mp4$/);
  expect(pub.data.seconds).toBe(42);

  expect((await admin(`/jobs/${job.id}/close`, {})).status).toBe(200);
  expect((await admin(`/jobs/${job.id}/publish`, { language: 'ka' })).status).toBe(409);
});

it('a waiting request can be started again or withdrawn; a recording one cannot', async () => {
  const other = customKey((await saveCustomItem({ title: { ka: 'QR', en: 'QR' }, description: { ka: 'ტ', en: 't' } }))!.id);
  const { data: { job } } = await (await admin('/jobs', { itemKey: other, storyboard: 'qr-generator', languages: ['ka'] })).json() as { data: { job: { id: string } } };
  const again = await admin(`/jobs/${job.id}/launch`, {});
  expect(again.status).toBe(200);
  expect((await again.json() as { data: { launch: string } }).data.launch).toBe('started');
  expect((await admin(`/jobs/${job.id}/close`, {})).status).toBe(200);
  expect((await admin(`/jobs/${job.id}/launch`, {})).status).toBe(409);
  expect((await worker('/claim')).status).toBe(204); // the withdrawn request is not recorded
});

it('a failed recording ends as failed and frees the item for a new request', async () => {
  const { data: { job } } = await (await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka', 'en'] })).json() as { data: { job: { id: string } } };
  expect((await worker('/claim')).status).toBe(200);
  expect((await worker(`/jobs/${job.id}/finish`, { ok: false, error: 'selector never appeared' })).status).toBe(200);
  const listed = await (await admin(`/jobs?itemKey=${encodeURIComponent(itemKey)}`)).json() as { data: { jobs: Array<{ id: string; status: string; error?: string }> } };
  expect(listed.data.jobs.find((j) => j.id === job.id)).toMatchObject({ status: 'failed', error: 'selector never appeared' });
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'] })).status).toBe(202);
});
