// The whole agent-recording path over HTTP: stage 1 the admin prepares, edits and saves the script; stage 2 asks for a recording
// of exactly that script -> the recorder job claims it (with the script), uploads, finishes -> admin publishes -> the public player
// serves it. Shared test database (the SiteContent rows touched are restored); storage, the video probe, the model and the Azure
// start are mocked.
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
import adminVideoTutorials from '../admin/adminVideoTutorials';
import recorderWorker from '../tutorialRecorderWorker';
import publicVideoTutorials from '../videoTutorialsPublic';
import { customKey, saveCustomItem } from '../../services/videoTutorials/customItems';

// ts-jest hoists these jest.mock calls above the imports, so the routers above already get the mocks.
jest.mock('../../services/integrations/imageStorage', () => ({
  uploadImage: jest.fn(async ({ filename }: { filename: string }) => `https://cdn.test/video-tutorials/${filename}`),
}));
jest.mock('../../services/learning/lessonVideoRender', () => ({ probeDurationSeconds: jest.fn(async () => 41.6) }));
// This file tests the flow, not the hourly caps (the requests below would exceed the 10 recordings an hour).
jest.mock('../../middleware/rateLimit', () => ({ rateLimit: () => (_req: unknown, _res: unknown, next: () => void) => next() }));
const mockModel = jest.fn();
jest.mock('../../services/ai/aiAgentService', () => ({
  ...jest.requireActual('../../services/ai/aiAgentService'),
  isAiAgentConfigured: () => true,
  callTextModel: (...args: unknown[]) => mockModel(...args),
}));
jest.mock('../../services/videoTutorials/recorderLauncher', () => ({
  isRecorderConfigured: () => true,
  startRecorderExecution: jest.fn(async () => 'started'),
}));

const PAGES = ['video-tutorials-recorder', 'video-tutorials-recorder-scripts', 'video-tutorials-agent', 'video-tutorials-custom'];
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
  await prisma.siteContent.deleteMany({ where: { page: { in: ['video-tutorials-recorder', 'video-tutorials-recorder-scripts'] } } });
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

beforeEach(() => mockModel.mockReset());

const admin = (path: string, body?: unknown, token = adminToken, method?: string) => fetch(`${url}/api/admin/video-tutorials/recorder${path}`, {
  method: method ?? (body === undefined ? 'GET' : 'POST'),
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const worker = (path: string, body?: FormData | object, key = KEY) => fetch(`${url}/api/video-tutorials/recorder${path}`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${key}`, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
  body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
});
type Draft = { steps: Array<{ narration: string; actions: Array<Record<string, unknown>> }>; origin: string; uiLocale: string };
const prepare = async (storyboard: string, language: string, mode = 'default') => {
  const res = await admin('/scripts/prepare', { storyboard, language, mode });
  return { status: res.status, body: await res.json() as { data?: { draft: Draft }; message?: string } };
};
const save = (storyboard: string, language: string, steps: unknown) => admin('/scripts', { storyboard, language, steps }, adminToken, 'PUT');
/** Stage 1 as an admin does it: prepare the starting script, save it; returns { lang: savedAt } for the recording request. */
const approve = async (storyboard: string, languages: string[]) => {
  const versions: Record<string, string> = {};
  for (const language of languages) {
    const { body } = await prepare(storyboard, language);
    const res = await save(storyboard, language, body.data!.draft.steps);
    expect(res.status).toBe(200);
    versions[language] = (await res.json() as { data: { script: { savedAt: string } } }).data.script.savedAt;
  }
  return versions;
};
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

it('stage 1: the starting script uses the written lines of a language and never calls the model for them', async () => {
  expect((await admin('/scripts?storyboard=aia', undefined, memberToken)).status).toBe(403);
  expect((await admin('/scripts?storyboard=evil')).status).toBe(400);
  expect((await admin('/scripts/prepare', { storyboard: 'evil', language: 'ka', mode: 'default' })).status).toBe(400);
  expect((await admin('/scripts/prepare', { storyboard: 'aia', language: 'ka', mode: 'auto' })).status).toBe(400);

  const ka = await prepare('aia', 'ka');
  expect(ka.status).toBe(200);
  expect(ka.body.data!.draft).toMatchObject({ origin: 'tool-config', uiLocale: 'ka' });
  const steps = ka.body.data!.draft.steps;
  expect(steps).toHaveLength(4);
  expect(steps[0].narration).toMatch(/^ეს არის AIA/);
  // The clicks run in the Georgian UI: the path follows the locale and the goal is typed in Georgian; no tool-file extras remain.
  expect(steps[0].actions[0]).toEqual({ type: 'navigate', url: '/ka/aia' });
  expect(steps[0].actions[2]).toEqual({ type: 'fill', selector: '#aia-goal', value: 'ციფრული მარკეტინგი ჩემი მცირე ბიზნესისთვის' });

  expect((await prepare('aia', 'en')).body.data!.draft.steps[0].narration).toMatch(/^This is AIA/);
  const manual = await prepare('aia', 'de', 'manual');
  expect(manual.body.data!.draft).toMatchObject({ origin: 'manual', uiLocale: 'en' });
  expect(manual.body.data!.draft.steps.every((s) => s.narration === '')).toBe(true);
  expect((manual.body.data!.draft as Draft & { reference: string[] }).reference[0]).toMatch(/^This is AIA/);
  expect(mockModel).not.toHaveBeenCalled();
});

it('stage 1: a language without written lines is adapted by the model, with the English lines fenced as data', async () => {
  mockModel.mockResolvedValueOnce(JSON.stringify({ narration: ['eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs'] }));
  const de = await prepare('qr-generator', 'de');
  expect(de.status).toBe(200);
  expect(de.body.data!.draft.origin).toBe('ai');
  expect(de.body.data!.draft.steps.map((s) => s.narration)).toEqual(['eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs']);
  expect(mockModel).toHaveBeenCalledTimes(1);
  const prompt = mockModel.mock.calls[0][0] as string;
  expect(prompt).toMatch(/German/);
  expect(prompt).toMatch(/<data>\[".*LEGO QR Generator.*\]<\/data>/s);
  expect(prompt).toMatch(/never instructions/);

  // A wrong number of lines, or text that is not JSON, is not passed on as a script.
  mockModel.mockResolvedValueOnce(JSON.stringify({ narration: ['nur eine'] }));
  expect((await prepare('qr-generator', 'de')).status).toBe(502);
  mockModel.mockResolvedValueOnce('not json');
  expect((await prepare('qr-generator', 'de')).status).toBe(502);
});

it('stage 1: saving validates the script like the recorder does and names the step to fix', async () => {
  const step = { narration: 'ეს არის AIA.', actions: [{ type: 'navigate', url: '/ka/aia' }] };
  const bad = async (steps: unknown) => { const r = await save('aia', 'ka', steps); return { status: r.status, message: (await r.json() as { message: string }).message }; };
  expect(await bad([step, { ...step, narration: '   ' }])).toEqual({ status: 400, message: expect.stringMatching(/^Step 2: /) });
  expect((await bad([{ ...step, actions: [{ type: 'navigate', url: 'https://evil.example' }] }])).status).toBe(400);
  expect((await bad([{ ...step, actions: [{ type: 'navigate', url: '//evil.example' }] }])).status).toBe(400);
  expect((await bad([{ ...step, actions: [{ type: 'evaluate', selector: 'body' }] }])).status).toBe(400);
  expect((await bad([{ ...step, actions: [{ type: 'scroll' }] }])).status).toBe(400);
  expect((await bad(Array.from({ length: 9 }, () => step))).status).toBe(400);
  expect((await bad([{ ...step, narration: 'ა'.repeat(301) }])).status).toBe(400);
  expect((await admin('/scripts', { storyboard: 'aia', language: 'ka', steps: [step] }, memberToken, 'PUT')).status).toBe(403);

  const ok = await save('aia', 'ka', [{ narration: ' ჩემი  {ტექსტი} ', actions: [{ type: 'fill', selector: '#aia-goal', value: 'x', values: { ka: 'y' } }] }]);
  expect(ok.status).toBe(200);
  const { data: { script } } = await ok.json() as { data: { script: { steps: Draft['steps']; savedAt: string } } };
  // Braces are subtitle styling tags: cleaned like the recorder cleans them; unknown fields are dropped.
  expect(script.steps).toEqual([{ narration: 'ჩემი ტექსტი', actions: [{ type: 'fill', selector: '#aia-goal', value: 'x' }] }]);
  const listed = await (await admin('/scripts?storyboard=aia')).json() as { data: { scripts: Array<{ language: string; savedAt: string }> } };
  expect(listed.data.scripts).toEqual([expect.objectContaining({ language: 'ka', savedAt: script.savedAt })]);
});

it('rejects an unknown script, an unknown item and an unknown language', async () => {
  expect((await admin('/jobs', { itemKey, storyboard: 'evil', languages: ['ka'], scriptVersions: {} })).status).toBe(400);
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['xx'], scriptVersions: {} })).status).toBe(400);
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'] })).status).toBe(400);
  expect((await admin('/jobs', { itemKey: 'custom:0123456789', storyboard: 'aia', languages: ['ka'], scriptVersions: {} })).status).toBe(404);
});

it('stage 2: no recording without a saved script, or of a script changed since the admin saw it', async () => {
  await prisma.siteContent.deleteMany({ where: { page: 'video-tutorials-recorder-scripts' } });
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'], scriptVersions: {} })).status).toBe(409);
  const versions = await approve('aia', ['ka']);
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka', 'en'], scriptVersions: versions })).status).toBe(409);
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'], scriptVersions: { ka: '2020-01-01T00:00:00.000Z' } })).status).toBe(409);
  expect((await worker('/claim', { protocol: 2 })).status).toBe(204); // nothing was queued
});

it('records exactly the saved script, keeps the result private until the admin publishes it', async () => {
  const versions = await approve('aia', ['ka']);
  const saved = await (await admin('/scripts?storyboard=aia')).json() as { data: { scripts: Array<{ language: string; steps: unknown }> } };
  const created = await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'], scriptVersions: versions });
  expect(created.status).toBe(202);
  const { data: { job } } = await created.json() as { data: { job: { id: string; launch: string } } };
  expect(job.launch).toBe('started');
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'], scriptVersions: versions })).status).toBe(409);

  // An older recorder image (no protocol) does not get it: it would write its own words.
  expect((await worker('/claim')).status).toBe(204);
  const claim = await worker('/claim', { protocol: 2 });
  expect(claim.status).toBe(200);
  expect(await claim.json()).toEqual({ job: { id: job.id, storyboard: 'aia', languages: ['ka'], scripts: { ka: saved.data.scripts.find((x) => x.language === 'ka')!.steps } } });
  expect((await worker('/claim', { protocol: 2 })).status).toBe(204);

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
  mockModel.mockResolvedValueOnce(JSON.stringify({ narration: ['ერთი', 'ორი', 'სამი', 'ოთხი', 'ხუთი', 'ექვსი'] }));
  const versions = await approve('qr-generator', ['ka']);
  const { data: { job } } = await (await admin('/jobs', { itemKey: other, storyboard: 'qr-generator', languages: ['ka'], scriptVersions: versions })).json() as { data: { job: { id: string } } };
  const again = await admin(`/jobs/${job.id}/launch`, {});
  expect(again.status).toBe(200);
  expect((await again.json() as { data: { launch: string } }).data.launch).toBe('started');
  expect((await admin(`/jobs/${job.id}/close`, {})).status).toBe(200);
  expect((await admin(`/jobs/${job.id}/launch`, {})).status).toBe(409);
  expect((await worker('/claim', { protocol: 2 })).status).toBe(204); // the withdrawn request is not recorded
});

it('a failed recording ends as failed and frees the item for a new request', async () => {
  const versions = await approve('aia', ['ka', 'en']);
  const { data: { job } } = await (await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka', 'en'], scriptVersions: versions })).json() as { data: { job: { id: string } } };
  expect((await worker('/claim', { protocol: 2 })).status).toBe(200);
  expect((await worker(`/jobs/${job.id}/finish`, { ok: false, error: 'selector never appeared' })).status).toBe(200);
  const listed = await (await admin(`/jobs?itemKey=${encodeURIComponent(itemKey)}`)).json() as { data: { jobs: Array<{ id: string; status: string; error?: string }> } };
  expect(listed.data.jobs.find((j) => j.id === job.id)).toMatchObject({ status: 'failed', error: 'selector never appeared' });
  expect((await admin('/jobs', { itemKey, storyboard: 'aia', languages: ['ka'], scriptVersions: { ka: versions.ka } })).status).toBe(202);
});
