// Aia personal learning plans (/api/aia-plan): access, saving a plan from the canvas (validated, the schedule
// recomputed on the server), progress, idempotent module marking, pause/resume, the archive, one open plan per user
// (also at the database), IDOR (someone else's plan or module is a 404), the saved conversation and module mini chats,
// syncing a changed course, retention and the account-deletion cleanup. Postgres, Prisma, Zod and the routes are
// real; only the text model is mocked (module-ask).
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import aiaPlanRouter from '../aiaPlans';
import aiaDemoRouter from '../aiaDemo';
import { errorHandler } from '../../middleware/errorHandler';
import { callTextModel } from '../../services/ai/aiAgentService';
import { isAzureOpenAiConfigured } from '../../services/ai/azureOpenAiService';
import { TOOL_LINKS } from '../../services/aiaDemo/canvas';
import { purgeOldChatMessages } from '../../services/aiaPlan/retention';
import { cleanupExpiredDeletedAccounts } from '../../services/account/accountCleanupService';

jest.mock('../../services/ai/aiAgentService', () => ({ ...jest.requireActual('../../services/ai/aiAgentService'), callTextModel: jest.fn(), isAiAgentConfigured: () => true }));
jest.mock('../../services/ai/azureOpenAiService', () => ({ ...jest.requireActual('../../services/ai/azureOpenAiService'), isAzureOpenAiConfigured: jest.fn(() => true) }));
const ai = jest.mocked(callTextModel);
const azureConfigured = jest.mocked(isAzureOpenAiConfigured);

const users: string[] = [];
let server: Server;
let base: string;
let n = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/aia-plan', aiaPlanRouter);
  app.use('/api/aia-demo', aiaDemoRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  ai.mockReset();
  azureConfigured.mockReturnValue(true);
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.user.deleteMany({ where: { id: { in: users } } }); // plans, modules and chat lines cascade
  await prisma.$disconnect();
});

async function admin() {
  const u = await createUser({ role: 'Student', adminRole: 'MANAGER' });
  users.push(u.id);
  return u;
}
type User = Awaited<ReturnType<typeof admin>>;
async function call(user: User | null, method: string, path: string, body?: unknown) {
  const token = user ? jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' }) : null;
  return fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.50.${++n % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

interface ModuleJson { id: string; title: string; status: 'LOCKED' | 'IN_PROGRESS' | 'COMPLETED'; startDay: number | null; endDay: number | null; installUrl: string | null; toolKey: string | null; completedAt: string | null }
interface ViewJson {
  plan: { id: string; status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED'; teachingLanguage: string; progressPercent: number; pausedAt: string | null; completedAt: string | null };
  canvas: { modules: ModuleJson[]; plan: { calendarDays: number; package: string } | null; profile: { goal: string | null } | null };
  messages: Array<{ role: 'aia' | 'guest'; text: string }>;
}
const json = async <T = { data: ViewJson }>(res: Response) => (await res.json()) as T;
const view = async (res: Response) => (await json(res)).data;

const mod = (title: string, minutes = 40, toolKey: string | null = 'figma') => ({ title, minutes, resource: { kind: 'video', title: 'სწრაფი დაწყება' }, toolKey, practice: 'გააკეთეთ ბანერი.' });
const canvas = (titles: string[] = ['Alpha', 'Beta'], over: Record<string, unknown> = {}) => ({
  diagnosticMode: 'thorough',
  diagnostic: [{ topic: 'Adobe Photoshop', status: 'confirmed', note: 'დადასტურებულია' }],
  profile: { goal: 'გრაფიკული დიზაინი', adjacentTool: 'Figma', daysPerWeek: 3, minutesPerSession: 40 },
  modules: titles.map((t) => mod(t)),
  showFinale: false,
  ...over,
});
const save = (user: User | null, titles?: string[], extra: Record<string, unknown> = {}, canvasOver: Record<string, unknown> = {}) =>
  call(user, 'POST', '/api/aia-plan', { canvas: canvas(titles, canvasOver), language: 'ka', ...extra });
const current = async (user: User) => (await json<{ data: ViewJson | null }>(await call(user, 'GET', '/api/aia-plan/current'))).data;
const mark = (user: User | null, id: string, completed: boolean) => call(user, 'PATCH', `/api/aia-plan/modules/${id}`, { completed });
const openPlans = (userId: string) => prisma.aiaLearningPlan.count({ where: { userId, status: { in: ['ACTIVE', 'PAUSED'] } } });
// Writes target the plan the page shows by id; these helpers use the user's current plan (a random uuid when there is none).
const NO_PLAN = '7b1c1c8e-3f0a-4c53-9c1e-0d1f2a3b4c5d';
const planIdOf = async (user: User) => (await current(user))?.plan.id ?? NO_PLAN;
const pause = async (user: User) => call(user, 'POST', '/api/aia-plan/pause', { planId: await planIdOf(user) });
const resume = async (user: User) => call(user, 'POST', '/api/aia-plan/resume', { planId: await planIdOf(user) });
const archive = (user: User, planId?: string) => call(user, 'POST', '/api/aia-plan/archive', planId ? { planId } : {});
const syncTo = (user: User, planId: string, titles: string[], language = 'ka') => call(user, 'PUT', '/api/aia-plan/current', { planId, canvas: canvas(titles), language });

describe('access', () => {
  it('needs login and the admin tier on every endpoint', async () => {
    const student = await createUser({ role: 'Student' });
    users.push(student.id);
    const id = '7b1c1c8e-3f0a-4c53-9c1e-0d1f2a3b4c5d';
    for (const [method, path, body] of [
      ['GET', '/api/aia-plan/current', undefined],
      ['GET', '/api/aia-plan/history', undefined],
      ['POST', '/api/aia-plan', { canvas: canvas(), language: 'ka' }],
      ['PUT', '/api/aia-plan/current', { planId: id, canvas: canvas(), language: 'ka' }],
      ['PATCH', `/api/aia-plan/modules/${id}`, { completed: true }],
      ['POST', '/api/aia-plan/pause', { planId: id }],
      ['POST', '/api/aia-plan/resume', { planId: id }],
      ['POST', '/api/aia-plan/archive', {}],
      ['POST', '/api/aia-plan/messages', { planId: id, lines: [{ role: 'guest', text: 'x' }] }],
      ['GET', `/api/aia-plan/modules/${id}/messages`, undefined],
    ] as const) {
      expect((await call(null, method, path, body)).status).toBe(401);
      expect((await call(student, method, path, body)).status).toBe(403);
    }
  });
});

describe('saving and restoring a plan', () => {
  it('there is no current plan before one is saved', async () => {
    const user = await admin();
    expect(await current(user)).toBeNull();
  });

  it('saves a plan, restores it after a "reload", and recomputes the schedule on the server', async () => {
    const user = await admin();
    const res = await save(user, ['Alpha', 'Beta'], {
      lines: [{ role: 'guest', text: 'მინდა დიზაინი' }, { role: 'aia', text: 'კარგი, დავიწყოთ.' }],
    });
    expect(res.status).toBe(201);
    const saved = await view(res);
    expect(saved.plan.status).toBe('ACTIVE');
    expect(saved.plan.teachingLanguage).toBe('ka');
    expect(saved.plan.progressPercent).toBe(0);
    expect(saved.canvas.modules.map((m) => [m.title, m.status])).toEqual([['Alpha', 'IN_PROGRESS'], ['Beta', 'LOCKED']]);
    // 2 x 40 min in 40-minute sessions, 3 days a week: session 2 lands on day 3 -> 3 calendar days, 7-day package.
    expect(saved.canvas.modules.map((m) => [m.startDay, m.endDay])).toEqual([[1, 1], [3, 3]]);
    expect(saved.canvas.plan).toMatchObject({ calendarDays: 3, package: 'payg7' });
    expect(saved.canvas.modules[0].id).toMatch(/^[0-9a-f-]{36}$/); // real ids, not "m1"

    const restored = (await current(user))!;
    expect(restored.plan.id).toBe(saved.plan.id);
    expect(restored.canvas.modules.map((m) => m.id)).toEqual(saved.canvas.modules.map((m) => m.id));
    expect(restored.messages.map((m) => [m.role, m.text])).toEqual([['guest', 'მინდა დიზაინი'], ['aia', 'კარგი, დავიწყოთ.']]);
  });

  it('never trusts the client with results: days, package and install links come from the server', async () => {
    const user = await admin();
    const evil = canvas(['Alpha'], {
      modules: [{ ...mod('Alpha'), toolKey: 'evil-site', installUrl: 'https://evil.example/x', startDay: 99, endDay: 99 }],
      plan: { calendarDays: 1, package: 'monthly' },
    });
    const saved = await view(await call(user, 'POST', '/api/aia-plan', { canvas: evil, language: 'ka' }));
    expect(saved.canvas.modules[0].toolKey).toBeNull();
    expect(saved.canvas.modules[0].installUrl).toBeNull();
    expect(saved.canvas.modules[0].startDay).toBe(1);

    await archive(user); // saving never replaces an open plan on its own
    const withTool = await view(await save(user, ['Alpha']));
    expect(withTool.canvas.modules[0].installUrl).toBe(TOOL_LINKS.figma);
    const row = await prisma.aiaLearningPlan.findUniqueOrThrow({ where: { id: withTool.plan.id } });
    expect(row).toMatchObject({ estimatedDays: 1, recommendedPackage: 'PAYG7', weeklyDays: 3, sessionMinutes: 40, diagnosticMode: 'THOROUGH' });
    expect(JSON.stringify(await prisma.aiaPlanModule.findMany({ where: { planId: withTool.plan.id } }))).not.toContain('https://');
  });

  it('rejects a plan with no modules, no schedule, a bad language or a malformed body', async () => {
    const user = await admin();
    const noModules = await save(user, [], {});
    expect(noModules.status).toBe(400);
    expect((await json<{ code: string }>(noModules)).code).toBe('NO_MODULES');
    const noSchedule = await save(user, ['Alpha'], {}, { profile: { goal: 'x', adjacentTool: null, daysPerWeek: null, minutesPerSession: null } });
    expect(noSchedule.status).toBe(400);
    expect((await json<{ code: string }>(noSchedule)).code).toBe('NO_SCHEDULE');
    expect((await save(user, ['Alpha'], { language: 'zz' })).status).toBe(400);
    expect((await call(user, 'POST', '/api/aia-plan', { language: 'ka' })).status).toBe(400);
    expect((await call(user, 'POST', '/api/aia-plan', { canvas: canvas(), language: 'ka', lines: Array(21).fill({ role: 'guest', text: 'x' }) })).status).toBe(400);
    expect(await current(user)).toBeNull();
  });

  it('saving never replaces an open plan on its own (409 PLAN_EXISTS); after an archive the new plan opens and the old one stays in the history', async () => {
    const user = await admin();
    const first = await view(await save(user, ['Alpha']));
    const [a] = first.canvas.modules;
    await mark(user, a.id, true);
    const refused = await save(user, ['Gamma']);
    expect(refused.status).toBe(409);
    expect((await json<{ code: string }>(refused)).code).toBe('PLAN_EXISTS');
    expect((await current(user))!.plan).toMatchObject({ id: first.plan.id, progressPercent: 100 }); // nothing was lost

    expect((await archive(user, first.plan.id)).status).toBe(200);
    const second = await view(await save(user, ['Gamma']));
    expect(second.plan.id).not.toBe(first.plan.id);
    expect(await openPlans(user.id)).toBe(1);
    expect((await current(user))!.plan.id).toBe(second.plan.id);
    const history = await json<{ data: Array<{ id: string; status: string }> }>(await call(user, 'GET', '/api/aia-plan/history'));
    expect(history.data.map((p) => [p.id, p.status])).toEqual([[second.plan.id, 'ACTIVE'], [first.plan.id, 'ARCHIVED']]);
  });

  it('two saves at the same instant: exactly one wins (201), the other is a 409, one open plan remains', async () => {
    const user = await admin();
    const results = await Promise.all([save(user, ['Alpha']), save(user, ['Beta'])]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(['PLAN_EXISTS', 'CONCURRENT_SAVE']).toContain((await json<{ code: string }>(results.find((r) => r.status === 409)!)).code);
    expect(await openPlans(user.id)).toBe(1);
  });

  it('the database itself refuses a second open plan (partial unique index)', async () => {
    const user = await admin();
    const data = { userId: user.id, teachingLanguage: 'ka' };
    await prisma.aiaLearningPlan.create({ data });
    await expect(prisma.aiaLearningPlan.create({ data: { ...data, status: 'PAUSED' } })).rejects.toThrow();
    await prisma.aiaLearningPlan.create({ data: { ...data, status: 'ARCHIVED' } }); // archived ones are unlimited
  });

  it('"new diagnostic" archives the current plan and is idempotent', async () => {
    const user = await admin();
    await save(user, ['Alpha']);
    const first = await json<{ data: { archived: number } }>(await archive(user));
    expect(first.data.archived).toBe(1);
    expect(await current(user)).toBeNull();
    expect((await json<{ data: { archived: number } }>(await archive(user))).data.archived).toBe(0);
  });
});

describe('progress: marking modules', () => {
  it('computes progress on the server, derives statuses, and completes / reopens the plan', async () => {
    const user = await admin();
    const saved = await view(await save(user, ['Alpha', 'Beta']));
    const [a, b] = saved.canvas.modules;

    const afterA = await view(await mark(user, a.id, true));
    expect(afterA.plan.progressPercent).toBe(50);
    expect(afterA.canvas.modules.map((m) => m.status)).toEqual(['COMPLETED', 'IN_PROGRESS']);
    expect(afterA.canvas.modules[0].completedAt).not.toBeNull();

    const done = await view(await mark(user, b.id, true));
    expect(done.plan).toMatchObject({ status: 'COMPLETED', progressPercent: 100 });
    expect(done.plan.completedAt).not.toBeNull();
    expect((await current(user))!.plan.status).toBe('COMPLETED'); // stays visible until a new diagnostic

    const reopened = await view(await mark(user, b.id, false));
    expect(reopened.plan).toMatchObject({ status: 'ACTIVE', progressPercent: 50, completedAt: null });
  });

  it('marking is idempotent: the same call twice changes nothing, not even the timestamp', async () => {
    const user = await admin();
    const [a] = (await view(await save(user, ['Alpha', 'Beta']))).canvas.modules;
    const once = await view(await mark(user, a.id, true));
    const twice = await view(await mark(user, a.id, true));
    expect(twice.plan.progressPercent).toBe(50);
    expect(twice.canvas.modules[0].completedAt).toBe(once.canvas.modules[0].completedAt);
    const undone = await view(await mark(user, a.id, false));
    expect((await view(await mark(user, a.id, false))).plan.progressPercent).toBe(undone.plan.progressPercent);
    expect(undone.plan.progressPercent).toBe(0);
  });

  it('any module may be marked (not only the next one) and a body without a boolean is a 400', async () => {
    const user = await admin();
    const [, b] = (await view(await save(user, ['Alpha', 'Beta']))).canvas.modules;
    const res = await view(await mark(user, b.id, true));
    expect(res.canvas.modules.map((m) => m.status)).toEqual(['IN_PROGRESS', 'COMPLETED']);
    expect((await call(user, 'PATCH', `/api/aia-plan/modules/${b.id}`, { completed: 'yes' })).status).toBe(400);
  });
});

describe('pause and resume', () => {
  it('pauses, keeps every module as it was, refuses marking while paused, and resumes', async () => {
    const user = await admin();
    const [a, b] = (await view(await save(user, ['Alpha', 'Beta']))).canvas.modules;
    await mark(user, a.id, true);

    const paused = await view(await pause(user));
    expect(paused.plan.status).toBe('PAUSED');
    expect(paused.plan.pausedAt).not.toBeNull();
    expect(paused.plan.progressPercent).toBe(50);
    const blocked = await mark(user, b.id, true);
    expect(blocked.status).toBe(409);
    expect((await json<{ code: string }>(blocked)).code).toBe('PLAN_PAUSED');
    expect(await openPlans(user.id)).toBe(1); // a paused plan still counts as the open plan

    const resumed = await view(await resume(user));
    expect(resumed.plan).toMatchObject({ status: 'ACTIVE', pausedAt: null, progressPercent: 50 });
    expect(resumed.canvas.modules.map((m) => m.status)).toEqual(['COMPLETED', 'IN_PROGRESS']);
    expect((await mark(user, b.id, true)).status).toBe(200);
  });

  it('pause and resume are idempotent, and need a plan', async () => {
    const user = await admin();
    expect((await pause(user)).status).toBe(404);
    expect((await resume(user)).status).toBe(404);
    await save(user, ['Alpha']);
    const first = await view(await pause(user));
    const again = await view(await pause(user));
    expect(again.plan.pausedAt).toBe(first.plan.pausedAt); // the original pause time is kept
    await resume(user);
    expect((await view(await resume(user))).plan.status).toBe('ACTIVE');
  });

  it('a finished plan cannot be paused', async () => {
    const user = await admin();
    const [a] = (await view(await save(user, ['Alpha']))).canvas.modules;
    await mark(user, a.id, true);
    const res = await pause(user);
    expect(res.status).toBe(409);
    expect((await json<{ code: string }>(res)).code).toBe('PLAN_COMPLETED');
  });
});

describe('IDOR: someone else\'s plan is a 404, exactly like a missing one', () => {
  it('cannot read, mark, or open the mini chat of another user\'s plan or module', async () => {
    const owner = await admin();
    const other = await admin();
    const [a] = (await view(await save(owner, ['Alpha', 'Beta']))).canvas.modules;

    expect(await current(other)).toBeNull();
    expect((await mark(other, a.id, true)).status).toBe(404);
    expect((await call(other, 'GET', `/api/aia-plan/modules/${a.id}/messages`)).status).toBe(404);
    const missing = await mark(other, '7b1c1c8e-3f0a-4c53-9c1e-0d1f2a3b4c5d', true);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual(await (await mark(other, a.id, true)).json()); // the same body: nothing is revealed
    expect((await mark(other, 'not-a-uuid', true)).status).toBe(404);
    // the owner's plan is untouched
    expect((await current(owner))!.plan.progressPercent).toBe(0);

    // other users' own actions never touch the owner's plan either
    await save(other, ['Gamma']);
    await pause(other);
    await archive(other);
    expect((await current(owner))!.plan.status).toBe('ACTIVE');
  });

  it('module-ask with someone else\'s moduleId is a 404 before any model call is spent', async () => {
    const owner = await admin();
    const other = await admin();
    const [a] = (await view(await save(owner, ['Alpha']))).canvas.modules;
    const res = await call(other, 'POST', '/api/aia-demo/module-ask', { moduleTitle: 'Alpha', question: 'საიდან დავიწყო?', moduleId: a.id });
    expect(res.status).toBe(404);
    expect(ai).not.toHaveBeenCalled();
    expect(await prisma.aiaChatMessage.count({ where: { moduleId: a.id } })).toBe(0);
  });

  it('an archived plan\'s module can no longer be marked', async () => {
    const user = await admin();
    const [a] = (await view(await save(user, ['Alpha']))).canvas.modules;
    await archive(user);
    expect((await mark(user, a.id, true)).status).toBe(404);
  });
});

describe('limits and races', () => {
  it('keeps only the newest 20 archived plans, so saving again and again cannot grow the history without end', async () => {
    const user = await admin();
    await prisma.aiaLearningPlan.createMany({ data: Array.from({ length: 25 }, (_, i) => ({ userId: user.id, teachingLanguage: 'ka', status: 'ARCHIVED' as const, goal: `old-${i}`, createdAt: new Date(Date.now() - (100 - i) * 60_000) })) });
    const saved = await view(await save(user, ['Alpha']));
    expect(await prisma.aiaLearningPlan.count({ where: { userId: user.id, status: 'ARCHIVED' } })).toBe(20);
    expect(await openPlans(user.id)).toBe(1);
    expect((await current(user))!.plan.id).toBe(saved.plan.id);
    // the oldest ones went, the newest archived ones stayed
    const goals = (await prisma.aiaLearningPlan.findMany({ where: { userId: user.id, status: 'ARCHIVED' }, select: { goal: true } })).map((p) => p.goal);
    expect(goals).not.toContain('old-0');
    expect(goals).toContain('old-24');
  });

  it('creating plans has its own, lower rate limit', async () => {
    const user = await admin();
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await save(user, ['Alpha'])).status;
    expect(last).toBe(429);
  });

  it('parallel saves of the chat never push a plan past its 500-line cap', async () => {
    const user = await admin();
    const saved = await view(await save(user, ['Alpha']));
    await prisma.aiaChatMessage.createMany({ data: Array.from({ length: 496 }, () => ({ planId: saved.plan.id, role: 'USER', content: 'fill', language: 'ka' })) });
    const four = { planId: saved.plan.id, lines: Array(4).fill({ role: 'guest', text: 'x' }) };
    const results = await Promise.all([1, 2, 3, 4].map(() => call(user, 'POST', '/api/aia-plan/messages', four)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect(await prisma.aiaChatMessage.count({ where: { planId: saved.plan.id } })).toBe(500);
  });

  it('two syncs at the same instant never leave a plan with more modules than the limit', async () => {
    const user = await admin();
    const planId = (await view(await save(user, ['Alpha']))).plan.id;
    const titles = (prefix: string) => ['Alpha', ...Array.from({ length: 7 }, (_, i) => `${prefix}${i}`)];
    const results = await Promise.all([syncTo(user, planId, titles('X')), syncTo(user, planId, titles('Y'))]);
    for (const r of results) expect(r.status).toBe(200);
    const plan = (await current(user))!;
    expect(plan.canvas.modules).toHaveLength(8);
    const rows = await prisma.aiaPlanModule.findMany({ where: { planId: plan.plan.id }, orderBy: { orderIndex: 'asc' } });
    expect(rows.map((m) => m.orderIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const names = rows.map((m) => m.title);
    expect(names.every((n) => n === 'Alpha' || n.startsWith('X')) || names.every((n) => n === 'Alpha' || n.startsWith('Y'))).toBe(true); // one whole canvas won, not a mix
  });

  it('a second window that still shows an archived plan cannot overwrite the newer plan (every write targets its own plan id)', async () => {
    const user = await admin();
    const p1 = await view(await save(user, ['Alpha', 'Beta']));
    await archive(user, p1.plan.id); // another window: "new diagnostic" ...
    const p2 = await view(await save(user, ['Gamma', 'Delta']));
    await mark(user, p2.canvas.modules[0].id, true); // ... a new plan with some progress

    // The first window still shows p1 and keeps talking: nothing it sends may touch p2.
    const stale = await syncTo(user, p1.plan.id, ['Alpha', 'Beta', 'Zeta']);
    expect(stale.status).toBe(404);
    expect((await call(user, 'POST', '/api/aia-plan/messages', { planId: p1.plan.id, lines: [{ role: 'guest', text: 'late line' }] })).status).toBe(404);
    expect((await call(user, 'POST', '/api/aia-plan/pause', { planId: p1.plan.id })).status).toBe(404);
    expect((await call(user, 'POST', '/api/aia-plan/resume', { planId: p1.plan.id })).status).toBe(404);
    expect((await archive(user, p1.plan.id)).status).toBe(200); // archiving the old one again is a harmless no-op ...
    const after = (await current(user))!;
    expect(after.plan).toMatchObject({ id: p2.plan.id, status: 'ACTIVE', progressPercent: 50 }); // ... p2 is untouched
    expect(after.canvas.modules.map((m) => [m.title, m.status])).toEqual([['Gamma', 'COMPLETED'], ['Delta', 'IN_PROGRESS']]);
    expect(after.messages).toEqual([]);
    expect(await prisma.aiaChatMessage.count({ where: { planId: p2.plan.id } })).toBe(0);
  });

  it('resuming derives the status again: a plan whose last open module was dropped while paused is finished, not "active at 100%"', async () => {
    const user = await admin();
    const saved = await view(await save(user, ['Alpha', 'Beta']));
    await mark(user, saved.canvas.modules[0].id, true);
    await pause(user);
    const dropped = await view(await syncTo(user, saved.plan.id, ['Alpha'])); // Aia drops "Beta" while the plan is paused
    expect(dropped.plan).toMatchObject({ status: 'PAUSED', progressPercent: 100, completedAt: null });

    const resumed = await view(await resume(user));
    expect(resumed.plan).toMatchObject({ status: 'COMPLETED', progressPercent: 100 });
    expect(resumed.plan.completedAt).not.toBeNull();
    expect((await pause(user)).status).toBe(409); // a finished plan cannot be paused
  });

  it('a module tick racing an archive cannot bring the archived plan back', async () => {
    const user = await admin();
    const [a] = (await view(await save(user, ['Alpha', 'Beta']))).canvas.modules;
    const planId = (await current(user))!.plan.id;
    await Promise.all([mark(user, a.id, true), archive(user)]);
    expect((await prisma.aiaLearningPlan.findUniqueOrThrow({ where: { id: planId } })).status).toBe('ARCHIVED');
    expect(await openPlans(user.id)).toBe(0);
  });
});

describe('syncing a changed course', () => {
  it('keeps the progress of modules that stay (matched by title), adds new ones, reorders', async () => {
    const user = await admin();
    const [a, b] = (await view(await save(user, ['Alpha', 'Beta']))).canvas.modules;
    await mark(user, a.id, true);

    const res = await call(user, 'PUT', '/api/aia-plan/current', { planId: await planIdOf(user), canvas: canvas(['Beta', 'Gamma', 'alpha ']), language: 'ka' });
    expect(res.status).toBe(200);
    const synced = await view(res);
    expect(synced.canvas.modules.map((m) => [m.title.trim(), m.status])).toEqual([['Beta', 'IN_PROGRESS'], ['Gamma', 'LOCKED'], ['alpha', 'COMPLETED']]);
    expect(synced.canvas.modules[0].id).toBe(b.id); // the same row, so its mini chat survives
    expect(synced.canvas.modules[2].id).toBe(a.id);
    expect(synced.plan.progressPercent).toBe(33);
    expect(await openPlans(user.id)).toBe(1);
  });

  it('modules Aia dropped disappear together with their mini chat', async () => {
    const user = await admin();
    const saved = await view(await save(user, ['Alpha', 'Beta']));
    const [, b] = saved.canvas.modules;
    await prisma.aiaChatMessage.createMany({ data: [{ planId: saved.plan.id, moduleId: b.id, role: 'USER', content: 'q', language: 'ka' }, { planId: saved.plan.id, role: 'USER', content: 'main line', language: 'ka' }] });
    const synced = await view(await call(user, 'PUT', '/api/aia-plan/current', { planId: await planIdOf(user), canvas: canvas(['Alpha']), language: 'ka' }));
    expect(synced.canvas.modules).toHaveLength(1);
    expect(synced.messages.map((m) => m.text)).toEqual(['main line']); // the dropped module's lines did not drift into the main chat
    expect(await prisma.aiaChatMessage.count({ where: { planId: saved.plan.id } })).toBe(1);
  });

  it('refuses a different teaching language (that is a new plan), a missing plan, and an empty course', async () => {
    const user = await admin();
    expect((await call(user, 'PUT', '/api/aia-plan/current', { planId: await planIdOf(user), canvas: canvas(), language: 'ka' })).status).toBe(404);
    await save(user, ['Alpha']);
    const lang = await call(user, 'PUT', '/api/aia-plan/current', { planId: await planIdOf(user), canvas: canvas(), language: 'en' });
    expect(lang.status).toBe(409);
    expect((await json<{ code: string }>(lang)).code).toBe('LANGUAGE_CHANGED');
    expect((await call(user, 'PUT', '/api/aia-plan/current', { planId: await planIdOf(user), canvas: canvas([]), language: 'ka' })).status).toBe(400);
    expect((await current(user))!.canvas.modules).toHaveLength(1);
  });
});

describe('the saved conversation and module mini chats', () => {
  it('appends lines in order, and caps a call, a line and the whole plan', async () => {
    const user = await admin();
    const saved = await view(await save(user, ['Alpha']));
    const ok = await call(user, 'POST', '/api/aia-plan/messages', { planId: await planIdOf(user), lines: [{ role: 'guest', text: 'one' }, { role: 'aia', text: 'two' }] });
    expect(ok.status).toBe(200);
    await call(user, 'POST', '/api/aia-plan/messages', { planId: await planIdOf(user), lines: [{ role: 'guest', text: 'three' }] });
    expect((await current(user))!.messages.map((m) => m.text)).toEqual(['one', 'two', 'three']);

    expect((await call(user, 'POST', '/api/aia-plan/messages', { planId: await planIdOf(user), lines: Array(5).fill({ role: 'guest', text: 'x' }) })).status).toBe(400);
    expect((await call(user, 'POST', '/api/aia-plan/messages', { planId: await planIdOf(user), lines: [{ role: 'guest', text: 'x'.repeat(901) }] })).status).toBe(400);
    expect((await call(user, 'POST', '/api/aia-plan/messages', { planId: await planIdOf(user), lines: [] })).status).toBe(400);
    expect((await call(user, 'POST', '/api/aia-plan/messages', { planId: await planIdOf(user), lines: [{ role: 'admin', text: 'x' }] })).status).toBe(400);

    await prisma.aiaChatMessage.createMany({ data: Array.from({ length: 497 }, () => ({ planId: saved.plan.id, role: 'USER', content: 'fill', language: 'ka' })) });
    const full = await call(user, 'POST', '/api/aia-plan/messages', { planId: await planIdOf(user), lines: [{ role: 'guest', text: 'late' }] });
    expect(full.status).toBe(409);
    expect((await json<{ code: string }>(full)).code).toBe('CHAT_FULL');
  });

  it('refuses lines when there is no plan', async () => {
    const user = await admin();
    expect((await call(user, 'POST', '/api/aia-plan/messages', { planId: await planIdOf(user), lines: [{ role: 'guest', text: 'x' }] })).status).toBe(404);
  });

  it('module-ask with a moduleId keeps the question and the answer in that module\'s mini chat only', async () => {
    const user = await admin();
    const [a, b] = (await view(await save(user, ['Alpha', 'Beta']))).canvas.modules;
    ai.mockImplementation(async (_p, _t, _i, options) => {
      options?.onUsage?.({ promptTokens: 100, completionTokens: 30 });
      return JSON.stringify({ answer: 'დაიწყეთ ბანერის ზომიდან.' });
    });
    const res = await call(user, 'POST', '/api/aia-demo/module-ask', { moduleTitle: 'Alpha', question: 'საიდან დავიწყო?', moduleId: a.id });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { saved: boolean }).saved).toBe(true);

    const lines = await json<{ data: Array<{ role: string; text: string }> }>(await call(user, 'GET', `/api/aia-plan/modules/${a.id}/messages`));
    expect(lines.data.map((m) => [m.role, m.text])).toEqual([['guest', 'საიდან დავიწყო?'], ['aia', 'დაიწყეთ ბანერის ზომიდან.']]);
    expect((await json<{ data: unknown[] }>(await call(user, 'GET', `/api/aia-plan/modules/${b.id}/messages`))).data).toEqual([]);
    expect((await current(user))!.messages).toEqual([]); // not in the main conversation

    // without a moduleId nothing is stored (the plain demo behaviour)
    const plain = await call(user, 'POST', '/api/aia-demo/module-ask', { moduleTitle: 'Alpha', question: 'კიდევ ერთი?' });
    expect(plain.status).toBe(200);
    expect('saved' in ((await plain.json()) as object)).toBe(false);
    expect(await prisma.aiaChatMessage.count({ where: { moduleId: a.id } })).toBe(2);
  });

  it('a full mini chat does not turn an answer that was already paid for into an error', async () => {
    const user = await admin();
    const saved = await view(await save(user, ['Alpha']));
    await prisma.aiaChatMessage.createMany({ data: Array.from({ length: 500 }, () => ({ planId: saved.plan.id, role: 'USER', content: 'fill', language: 'ka' })) });
    ai.mockImplementation(async () => JSON.stringify({ answer: 'პასუხი.' }));
    const res = await call(user, 'POST', '/api/aia-demo/module-ask', { moduleTitle: 'Alpha', question: 'კითხვა?', moduleId: saved.canvas.modules[0].id });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { answer: string }; saved: boolean };
    expect(body.data.answer).toBe('პასუხი.');
    expect(body.saved).toBe(false);
  });
});

describe('retention and account deletion', () => {
  it('deletes chat lines older than 12 months and nothing else', async () => {
    const user = await admin();
    const saved = await view(await save(user, ['Alpha']));
    const yearAndADay = new Date();
    yearAndADay.setMonth(yearAndADay.getMonth() - 12);
    yearAndADay.setDate(yearAndADay.getDate() - 1);
    const recent = new Date(Date.now() - 24 * 3600 * 1000);
    await prisma.aiaChatMessage.createMany({
      data: [
        { planId: saved.plan.id, role: 'USER', content: 'old', language: 'ka', createdAt: yearAndADay },
        { planId: saved.plan.id, role: 'USER', content: 'recent', language: 'ka', createdAt: recent },
      ],
    });
    expect(await purgeOldChatMessages()).toBeGreaterThanOrEqual(1);
    const left = await prisma.aiaChatMessage.findMany({ where: { planId: saved.plan.id } });
    expect(left.map((m) => m.content)).toEqual(['recent']);
    expect((await current(user))!.canvas.modules).toHaveLength(1); // the plan and its progress stay
  });

  it('removes plans, modules and chat lines when an expired account is anonymised, and when it is hard-deleted', async () => {
    const anonymised = await createUser({ role: 'Student' });
    const deleted = await createUser({ role: 'Student' });
    users.push(anonymised.id, deleted.id);
    const makePlan = (userId: string) =>
      prisma.aiaLearningPlan.create({
        data: { userId, teachingLanguage: 'ka', modules: { create: [{ orderIndex: 0, title: 'Alpha', minutes: 40 }] }, messages: { create: [{ role: 'USER', content: 'private goal', language: 'ka' }] } },
      });
    await makePlan(anonymised.id);
    await makePlan(deleted.id);
    const longAgo = new Date(Date.now() - 61 * 24 * 3600 * 1000);
    await prisma.user.updateMany({ where: { id: { in: [anonymised.id, deleted.id] } }, data: { deletionRequestedAt: longAgo } });

    // Force the anonymise branch for one of them (as if a foreign key kept the row), the other one is hard-deleted.
    const realDelete = prisma.user.delete.bind(prisma.user);
    const spy = jest.spyOn(prisma.user, 'delete').mockImplementation(((args: { where: { id: string } }) => {
      if (args.where.id === anonymised.id) return Promise.reject(new Error('foreign key')) as never;
      return realDelete(args as never) as never;
    }) as never);
    try {
      const result = await cleanupExpiredDeletedAccounts();
      expect(result.anonymizedUserIds).toContain(anonymised.id);
      expect(result.hardDeletedUserIds).toContain(deleted.id);
    } finally {
      spy.mockRestore();
    }
    for (const id of [anonymised.id, deleted.id]) {
      expect(await prisma.aiaLearningPlan.count({ where: { userId: id } })).toBe(0);
    }
    expect(await prisma.aiaChatMessage.count({ where: { content: 'private goal', plan: { userId: anonymised.id } } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: anonymised.id }, select: { dataPurgedAt: true } })).toMatchObject({ dataPurgedAt: expect.any(Date) });
  });
});
