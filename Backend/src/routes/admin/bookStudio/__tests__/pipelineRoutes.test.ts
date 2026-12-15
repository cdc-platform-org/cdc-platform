/** Phase A1 admin endpoints through the real router + DB: authz, validation, status mapping, cap refusal, price-before-click. */
import 'express-async-errors';
import express, { NextFunction, Request, Response } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { prisma } from '../../../../lib/prisma';
import { createUser } from '../../../../test/factories';
import { errorHandler } from '../../../../middleware/errorHandler';
import bookStudioRouter from '../index';
import { chapterJson, outlineJson, sampleBible } from '../../../../services/bookStudio/__tests__/fixtures';

const mockComplete = jest.fn();
jest.mock('../../../../services/bookStudio/pipeline/modelClient', () => ({
  ...jest.requireActual('../../../../services/bookStudio/pipeline/modelClient'),
  azureTextModel: { complete: (...a: unknown[]) => mockComplete(...a) },
}));
jest.mock('../../../../middleware/auth', () => ({
  ...jest.requireActual('../../../../middleware/auth'),
  authenticate: (req: Request, res: Response, next: NextFunction) => {
    const id = req.header('x-test-user');
    if (!id) return res.status(401).json({ message: 'Authentication required.' });
    req.user = { id } as Request['user'];
    next();
  },
}));

let server: Server;
let baseUrl: string;
let manager: { id: string };
let learner: { id: string };
let projectId: string;
const reply = (text: string) => ({ text, promptTokens: 1000, completionTokens: 500 });

async function call(method: string, path: string, user: { id: string } | null, body?: unknown) {
  const res = await fetch(`${baseUrl}/api/admin/book-studio${path}`, {
    method, headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user.id } : {}) }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, json: (await res.json().catch(() => ({}))) as { data?: any; message?: string; code?: string } };
}

beforeAll(async () => {
  manager = await createUser({ adminRole: 'MANAGER' });
  learner = await createUser();
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/admin/book-studio', bookStudioRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const created = await call('POST', '/projects', manager, { title: 'Route A1', genre: 'productivity', language: 'EN' });
  projectId = created.json.data.id;
});
afterAll(async () => {
  await prisma.studioAuditLog.deleteMany({ where: { actorId: manager.id } });
  await prisma.studioProject.deleteMany({ where: { createdById: manager.id } });
  await prisma.user.deleteMany({ where: { id: { in: [manager.id, learner.id] } } });
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  await prisma.$disconnect();
});
beforeEach(() => mockComplete.mockReset());

describe('A1 endpoints', () => {
  test('every pipeline endpoint needs an admin; unknown project is 404', async () => {
    for (const [m, p] of [['GET', `/projects/${projectId}/bible`], ['POST', `/projects/${projectId}/outline`], ['POST', `/projects/${projectId}/chapters/1/draft`], ['GET', `/projects/${projectId}/stage-runs`]]) {
      expect((await call(m, p, null)).status).toBe(401);
      expect((await call(m, p, learner)).status).toBe(403);
    }
    expect((await call('GET', '/projects/nope/bible', manager)).status).toBe(404);
  });

  test('bible: read, save with version check, conflict, invalid body, lock and unlock', async () => {
    const got = await call('GET', `/projects/${projectId}/bible`, manager);
    expect(got.status).toBe(200);
    expect(got.json.data.version).toBe(1);
    expect((await call('PUT', `/projects/${projectId}/bible`, manager, { bible: { x: 1 }, expectedVersion: 1 })).status).toBe(400);
    expect((await call('PUT', `/projects/${projectId}/bible`, manager, { bible: sampleBible(projectId, 'EN') })).status).toBe(400); // expectedVersion required
    const saved = await call('PUT', `/projects/${projectId}/bible`, manager, { bible: sampleBible(projectId, 'EN'), expectedVersion: 1, note: 'filled' });
    expect(saved.status).toBe(200);
    expect(saved.json.data.version).toBe(2);
    expect((await call('PUT', `/projects/${projectId}/bible`, manager, { bible: { ...sampleBible(projectId, 'EN'), premise: { ...sampleBible(projectId, 'EN').premise, logline: 'stale edit' } }, expectedVersion: 1 })).status).toBe(409);
    expect((await call('GET', `/projects/${projectId}/bible/versions`, manager)).json.data).toHaveLength(2);
    expect((await call('GET', `/projects/${projectId}/bible/versions/1`, manager)).status).toBe(200);
    expect((await call('GET', `/projects/${projectId}/bible/versions/abc`, manager)).status).toBe(400);
    expect((await call('GET', `/projects/${projectId}/bible/versions/61`, manager)).status).toBe(404); // valid number beyond 60: not found, not 'bad'

    expect((await call('POST', `/projects/${projectId}/bible/lock`, manager, { part: 'visual' })).json.data.lockedParts).toEqual(['visual']);
    const changed = sampleBible(projectId, 'EN'); changed.visual.artDirection = 'neon';
    const blocked = await call('PUT', `/projects/${projectId}/bible`, manager, { bible: changed, expectedVersion: 2 });
    expect(blocked.status).toBe(409);
    expect(blocked.json.message).toMatch(/locked/);
    expect((await call('POST', `/projects/${projectId}/bible/unlock`, manager, { part: 'visual' })).json.data.staleParts).toEqual(['visual']);
    expect((await call('POST', `/projects/${projectId}/bible/lock`, manager, { part: 'nonsense' })).status).toBe(400);
  });

  test('outline: price first, then generate (mock model), approve, chapter 1 draft, approve chapter', async () => {
    const est = await call('POST', `/projects/${projectId}/outline/estimate`, manager, { chapters: 3, wordsPerChapter: 300 });
    expect(est.status).toBe(200);
    expect(est.json.data.estimateUsd).toBeGreaterThan(0);
    expect(mockComplete).not.toHaveBeenCalled(); // an estimate never calls the model
    expect((await call('POST', `/projects/${projectId}/outline/estimate`, manager, { chapters: 1 })).status).toBe(400);

    mockComplete.mockResolvedValueOnce(reply(outlineJson('EN')));
    const gen = await call('POST', `/projects/${projectId}/outline`, manager, { chapters: 3, wordsPerChapter: 300 });
    expect(gen.status).toBe(201);
    expect(gen.json.data.costUsd).toBeGreaterThan(0);
    expect((await call('POST', `/projects/${projectId}/chapters/1/draft`, manager)).status).toBe(409); // outline not approved yet
    expect((await call('POST', `/projects/${projectId}/outline/approve`, manager)).json.data.status).toBe('APPROVED');

    const chEst = await call('GET', `/projects/${projectId}/chapters/1/estimate`, manager);
    expect(chEst.json.data.worstCaseUsd).toBeGreaterThan(chEst.json.data.expectedUsd);
    mockComplete.mockResolvedValueOnce(reply(chapterJson('EN'))).mockResolvedValueOnce(reply(JSON.stringify({ memory: 'm' })));
    const draft = await call('POST', `/projects/${projectId}/chapters/1/draft`, manager);
    expect(draft.status).toBe(201);
    expect(draft.json.data.status).toBe('READY_FOR_REVIEW');
    expect((await call('GET', `/projects/${projectId}/chapters`, manager)).json.data).toHaveLength(1);
    expect((await call('GET', `/projects/${projectId}/chapters/1`, manager)).json.data.title).toBe('Chapter 1');
    expect((await call('GET', `/projects/${projectId}/chapters/0`, manager)).status).toBe(400);
    expect((await call('POST', `/projects/${projectId}/chapters/1/approve`, manager)).json.data.status).toBe('APPROVED');
    expect((await call('GET', `/projects/${projectId}/stage-runs`, manager)).json.data.length).toBeGreaterThanOrEqual(3);
  });

  test('cap refusal is 402 with the cap code and never calls the model; an unusable answer is 502', async () => {
    await prisma.studioProject.update({ where: { id: projectId }, data: { spendCapUsd: 0.0001 } });
    mockComplete.mockClear();
    const refused = await call('POST', `/projects/${projectId}/chapters/2/draft`, manager);
    expect(refused.status).toBe(402);
    expect(refused.json.code).toBe('PROJECT_CAP');
    expect(mockComplete).not.toHaveBeenCalled();

    await prisma.studioProject.update({ where: { id: projectId }, data: { spendCapUsd: 15 } });
    mockComplete.mockResolvedValue(reply('definitely not json'));
    const bad = await call('POST', `/projects/${projectId}/chapters/2/draft`, manager);
    expect(bad.status).toBe(502);
    expect(bad.json.message).toMatch(/billed/);
  });
});
