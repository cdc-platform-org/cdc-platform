/**
 * Book Studio admin API through the real router against the test DB: auth gates, validation, project lifecycle,
 * settings audit, the KDP calculator, and the Prisma cost store (caps + advisory-lock serialisation).
 */
import 'express-async-errors';
import express, { NextFunction, Request, Response } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { prisma } from '../../../../lib/prisma';
import { createUser } from '../../../../test/factories';
import { errorHandler } from '../../../../middleware/errorHandler';
import bookStudioRouter from '../index';
import { createCostGuard } from '../../../../services/bookStudio/cost/costGuard';
import { updateStudioSettings } from '../../../../services/bookStudio/settings';
import { loadCostLimits, prismaCostStore } from '../../../../services/bookStudio/cost/prismaCostStore';

// Identity comes from a header; the REAL requireAdminRole still reads adminRole from the database.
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
let superAdmin: { id: string };
let manager: { id: string };
let learner: { id: string };

async function call(method: string, path: string, user: { id: string } | null, body?: unknown) {
  const res = await fetch(`${baseUrl}/api/admin/book-studio${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user.id } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as { data?: any; message?: string } & Record<string, unknown> };
}

beforeAll(async () => {
  superAdmin = await createUser({ adminRole: 'SUPER_ADMIN' });
  manager = await createUser({ adminRole: 'MANAGER' });
  learner = await createUser();
  const app = express();
  app.use(express.json());
  app.use('/api/admin/book-studio', bookStudioRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  const ids = [superAdmin.id, manager.id, learner.id];
  await prisma.studioAuditLog.deleteMany({ where: { actorId: { in: ids } } });
  await prisma.studioProject.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.studioSettings.deleteMany({});
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  await prisma.$disconnect();
});

describe('book studio admin API', () => {
  test('requires authentication and an admin role', async () => {
    expect((await call('GET', '/', null)).status).toBe(401);
    expect((await call('GET', '/', learner)).status).toBe(403);
  });

  test('overview shows the owner-approved defaults', async () => {
    const { status, json } = await call('GET', '/', manager);
    expect(status).toBe(200);
    expect(json.data.settings).toMatchObject({ dailyCapUsd: 50, monthlyCapUsd: 400, projectCapEnUsd: 15, projectCapKaUsd: 30 });
    expect(json.data.settings.modules['book-engine'].enabled).toBe(true);
    expect(json.data.settings.modules.film.enabled).toBe(false);
    expect(json.data.settings.providers.tts).toEqual({ ka: 'gemini', en: 'azure' });
    expect(json.data.modules.map((m: { key: string }) => m.key)).toEqual(['book-engine', 'marketing', 'audio', 'film']);
  });

  test('project create validates input and applies the per-language cap', async () => {
    expect((await call('POST', '/projects', manager, { title: '', genre: 'x', language: 'EN' })).status).toBe(400);
    expect((await call('POST', '/projects', manager, { title: 'T', genre: 'x', language: 'RU' })).status).toBe(400);
    const en = await call('POST', '/projects', manager, { title: 'EN book', genre: 'business', language: 'EN' });
    const ka = await call('POST', '/projects', manager, { title: 'KA წიგნი', genre: 'self-help', language: 'KA', trimPreset: '5.5x8.5', bleed: true });
    expect(en.status).toBe(201);
    expect(en.json.data).toMatchObject({ trimPreset: '6x9', paperType: 'white', spendCapUsd: 15, status: 'DRAFT' });
    expect(ka.json.data).toMatchObject({ language: 'KA', trimPreset: '5.5x8.5', bleed: true, spendCapUsd: 30 });
    expect((await call('POST', '/projects', manager, { title: 'T', genre: 'x', language: 'EN', spendCapUsd: 5000 })).status).toBe(403);
    expect((await call('POST', '/projects', superAdmin, { title: 'T', genre: 'x', language: 'EN', spendCapUsd: 40 })).json.data.spendCapUsd).toBe(40);
    const one = await call('GET', `/projects/${en.json.data.id}`, manager);
    expect(one.json.data.spentUsd).toBe(0);
    expect((await call('GET', '/projects/does-not-exist', manager)).status).toBe(404);
    const archived = await call('PATCH', `/projects/${en.json.data.id}/status`, manager, { status: 'ARCHIVED' });
    expect(archived.json.data.status).toBe('ARCHIVED');
    expect((await call('PATCH', `/projects/${en.json.data.id}/status`, manager, { status: 'NOPE' })).status).toBe(400);
  });

  test('only SUPER_ADMIN may change caps, and the change is audited', async () => {
    expect((await call('PUT', '/settings', manager, { dailyCapUsd: 500 })).status).toBe(403);
    expect((await call('PUT', '/settings', superAdmin, { dailyCapUsd: -1 })).status).toBe(400);
    expect((await call('PUT', '/settings', superAdmin, { providers: { tts: { ka: '../evil' } } })).status).toBe(400);
    // Georgian is Gemini only: switching it to Azure is refused.
    expect((await call('PUT', '/settings', superAdmin, { providers: { tts: { ka: 'azure' } } })).status).toBe(400);
    const ok = await call('PUT', '/settings', superAdmin, { dailyCapUsd: 75, modules: { marketing: { enabled: true } } });
    expect(ok.status).toBe(200);
    expect(ok.json.data.dailyCapUsd).toBe(75);
    expect(ok.json.data.modules.marketing).toEqual({ enabled: true, capUsd: 5 });
    expect(await prisma.studioAuditLog.count({ where: { actorId: superAdmin.id, action: 'settings.update' } })).toBe(1);
    await call('PUT', '/settings', superAdmin, { dailyCapUsd: 50, modules: { marketing: { enabled: false } } });
  });

  test('KDP calculator returns geometry and rejects bad input', async () => {
    const { status, json } = await call('GET', '/kdp/calc?trim=6x9&pages=151&paper=cream&bleed=true', manager);
    expect(status).toBe(200);
    expect(json.data).toMatchObject({ finalPages: 152, gutterIn: 0.5, minOuterMarginIn: 0.375, spineTextAllowed: true });
    expect(json.data.interiorPage).toEqual({ widthIn: 6.125, heightIn: 9.25 });
    expect(json.data.cover.spineIn).toBeCloseTo(0.38, 4);
    expect((await call('GET', '/kdp/calc?trim=7x7&pages=100', manager)).status).toBe(400);
    expect((await call('GET', '/kdp/calc?trim=6x9&pages=10', manager)).status).toBe(400); // below KDP's minimum
  });
});

describe('prismaCostStore against Postgres', () => {
  test('reserves, enforces the project cap under parallel load, and settles', async () => {
    const project = await prisma.studioProject.create({
      data: { createdById: manager.id, title: 'cap test', genre: 'g', language: 'EN', status: 'ACTIVE', spendCapUsd: 10 },
    });
    const guard = createCostGuard({ store: prismaCostStore, getLimits: loadCostLimits });
    const attempts = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => guard.reserve({ projectId: project.id, module: 'book-engine', stage: 'draft', itemKey: `c${i}`, estimateUsd: 3 })),
    );
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(3); // 3 x $3 = $9 <= $10; a 4th would be $12
    const failures = attempts.filter((a): a is PromiseRejectedResult => a.status === 'rejected');
    expect(failures.every((f) => f.reason?.code === 'PROJECT_CAP')).toBe(true);

    const first = attempts.find((a) => a.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof guard.reserve>>>;
    await first.value.settle(1.25, { model: 'test', tokensIn: 10, tokensOut: 20 });
    const detail = await call('GET', `/projects/${project.id}`, manager);
    expect(detail.json.data.spentUsd).toBeCloseTo(1.25 + 3 + 3, 6);
    expect(detail.json.data.spendByModule['book-engine']).toBeCloseTo(7.25, 6);
    const costs = await call('GET', `/costs?projectId=${project.id}`, manager);
    expect(costs.json.data).toHaveLength(3);
  });

  test('a disabled module cannot reserve even with budget left', async () => {
    const project = await prisma.studioProject.create({ data: { createdById: manager.id, title: 'film off', genre: 'g', language: 'EN', status: 'ACTIVE' } });
    const guard = createCostGuard({ store: prismaCostStore, getLimits: loadCostLimits });
    await expect(guard.reserve({ projectId: project.id, module: 'film', stage: 'video', estimateUsd: 1 })).rejects.toMatchObject({ code: 'MODULE_DISABLED' });
  });

  test('a Georgian project gets the larger Book Engine cap (KA $30 vs EN $15 module cap)', async () => {
    const ka = await prisma.studioProject.create({ data: { createdById: manager.id, title: 'ka cap', genre: 'g', language: 'KA', status: 'ACTIVE', spendCapUsd: 30 } });
    const en = await prisma.studioProject.create({ data: { createdById: manager.id, title: 'en cap', genre: 'g', language: 'EN', status: 'ACTIVE', spendCapUsd: 30 } });
    const guard = createCostGuard({ store: prismaCostStore, getLimits: loadCostLimits });
    await expect(guard.reserve({ projectId: ka.id, module: 'book-engine', stage: 'draft', itemKey: 'a', estimateUsd: 20 })).resolves.toBeDefined();
    await expect(guard.reserve({ projectId: en.id, module: 'book-engine', stage: 'draft', itemKey: 'a', estimateUsd: 20 })).rejects.toMatchObject({ code: 'MODULE_CAP' });
  });

  test('a module must be selected for the project, not only switched on globally', async () => {
    await updateStudioSettings({ modules: { marketing: { enabled: true } } });
    try {
      const bookOnly = await prisma.studioProject.create({ data: { createdById: manager.id, title: 'book only', genre: 'g', language: 'EN', status: 'ACTIVE', modules: ['book-engine'] } });
      const withMarketing = await prisma.studioProject.create({ data: { createdById: manager.id, title: 'with mkt', genre: 'g', language: 'EN', status: 'ACTIVE', spendCapUsd: 25, modules: ['book-engine', 'marketing'] } });
      const guard = createCostGuard({ store: prismaCostStore, getLimits: loadCostLimits });
      await expect(guard.reserve({ projectId: bookOnly.id, module: 'marketing', stage: 'mockups', estimateUsd: 1 })).rejects.toMatchObject({ code: 'MODULE_DISABLED' });
      await expect(guard.reserve({ projectId: withMarketing.id, module: 'marketing', stage: 'mockups', estimateUsd: 1 })).resolves.toBeDefined();
    } finally {
      await updateStudioSettings({ modules: { marketing: { enabled: false } } });
    }
  });

  test('the default project cap adds the caps of the other selected modules', async () => {
    const res = await call('POST', '/projects', manager, { title: 'bundle', genre: 'g', language: 'EN', modules: ['book-engine', 'marketing', 'audio'] });
    expect(res.json.data.spendCapUsd).toBe(15 + 5 + 15);
    const ka = await call('POST', '/projects', manager, { title: 'ka bundle', genre: 'g', language: 'KA', modules: ['book-engine', 'audio'] });
    expect(ka.json.data.spendCapUsd).toBe(30 + 15);
  });
});
