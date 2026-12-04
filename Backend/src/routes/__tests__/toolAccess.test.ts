/**
 * Universal ecosystem tool access (routes/toolAccess.ts, routes/admin/adminToolAccess.ts, services/toolAccess/):
 * auto-trial once-only with its credits, lazy expiry, admin extend / unlimited / revoke, trial settings, test
 * credits, admin-only guard, and the credit metering of the trial inside requireDigitalToolAccess.
 * Runs against the throw-away test DB (src/test/setupEnv.ts).
 */
import 'express-async-errors';
import express, { Request, Response } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import { authenticate } from '../../middleware/auth';
import toolAccessRouter from '../toolAccess';
import adminToolAccessRouter from '../admin/adminToolAccess';
import { requireDigitalToolAccess, resolveDigitalToolAccess } from '../../services/marketplace/digitalToolAccessService';
import { checkToolAccess } from '../../services/toolAccess/toolAccessService';

const TOOL = 'cnc-dxf';
const DAY = 86_400_000;
let server: Server;
let base: string;
let n = 0;
const users: string[] = [];
type U = Awaited<ReturnType<typeof createUser>>;

async function user(overrides: Parameters<typeof createUser>[0] = {}) { const u = await createUser({ role: 'Student', ...overrides }); users.push(u.id); return u; }
async function api(u: U | null, path: string, body?: unknown, method?: string) {
  const token = u ? jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' }) : null;
  return fetch(`${base}${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.9.${++n % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const wallet = async (id: string) => (await prisma.aiCreditWallet.findUnique({ where: { userId: id } }))?.topupBalance ?? 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/tool-access', toolAccessRouter);
  app.use('/api/admin/tool-access', adminToolAccessRouter);
  // A stand-in tool API: 1 vector credit per call, like POST /api/cnc-dxf/generate.
  app.post('/api/probe', authenticate, requireDigitalToolAccess(TOOL, { credits: 'cnc-dxf.vector' }), (_req: Request, res: Response) => res.json({ source: res.locals.toolAccess?.source }));
  app.use(errorHandler);
  server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await prisma.toolAccessConfig.deleteMany({ where: { toolKey: TOOL } });
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.toolAccessConfig.deleteMany({ where: { toolKey: TOOL } });
  await prisma.aiCreditLedger.deleteMany({ where: { userId: { in: users } } });
  await prisma.aiCreditWallet.deleteMany({ where: { userId: { in: users } } });
  await prisma.userToolAccess.deleteMany({ where: { userId: { in: users } } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.loginEvent.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

test('the registry lists Photo to CNC DXF with a 7-day auto-trial by default', async () => {
  const res = await api(null, '/api/tool-access/tools');
  expect(res.status).toBe(200);
  const { data } = await res.json() as { data: { key: string; autoTrialEnabled: boolean; trialDays: number }[] };
  expect(data.find((t) => t.key === TOOL)).toMatchObject({ autoTrialEnabled: true, trialDays: 7 });
});

test('auto-trial: starts once, gives its credits once, opens the tool as ECOSYSTEM, and a second start is refused', async () => {
  const u = await user();
  const before = await (await api(u, `/api/tool-access/${TOOL}`)).json() as { data: { canStartTrial: boolean; allowed: boolean } };
  expect(before.data).toMatchObject({ canStartTrial: true, allowed: false });
  const start = await api(u, `/api/tool-access/${TOOL}/trial`, {});
  expect(start.status).toBe(201);
  const { data } = await start.json() as { data: { ecosystem: { status: string; daysLeft: number } } };
  expect(data.ecosystem).toMatchObject({ status: 'trial', daysLeft: 7 });
  expect(await wallet(u.id)).toBe(10);
  expect((await resolveDigitalToolAccess(u.id, u.email, TOOL)).source).toBe('ECOSYSTEM');
  const again = await api(u, `/api/tool-access/${TOOL}/trial`, {});
  expect(again.status).toBe(409);
  expect(await wallet(u.id)).toBe(10);
});

test('the trial pays AI actions with wallet credits; an admin grant is not metered', async () => {
  const trialUser = await user();
  await api(trialUser, `/api/tool-access/${TOOL}/trial`, {});
  const probe = await api(trialUser, '/api/probe', {});
  expect(probe.status).toBe(200);
  expect(await probe.json()).toEqual({ source: 'ECOSYSTEM' });
  expect(await wallet(trialUser.id)).toBe(9);

  const admin = await user({ adminRole: 'SUPER_ADMIN' });
  const tester = await user();
  expect((await api(admin, `/api/admin/tool-access/users/${tester.id}/${TOOL}/extend`, { days: 7 })).status).toBe(200);
  expect((await api(tester, '/api/probe', {})).status).toBe(200);
  expect(await wallet(tester.id)).toBe(0);
});

test('an expired trial blocks the tool, is written back as expired, and the old capped trial does not reopen it', async () => {
  const u = await user();
  await api(u, `/api/tool-access/${TOOL}/trial`, {});
  await prisma.userToolAccess.update({ where: { userId_toolKey: { userId: u.id, toolKey: TOOL } }, data: { expiresAt: new Date(Date.now() - 1000) } });
  expect((await checkToolAccess(u.id, TOOL)).allowed).toBe(false);
  expect((await prisma.userToolAccess.findUniqueOrThrow({ where: { userId_toolKey: { userId: u.id, toolKey: TOOL } } })).status).toBe('expired');
  await prisma.aiToolTrial.create({ data: { userId: u.id, toolKey: TOOL, endsAt: new Date(Date.now() + DAY), capUnits: 1 } });
  const probe = await api(u, '/api/probe', {});
  expect(probe.status).toBe(403);
  expect(await probe.json()).toMatchObject({ code: 'TRIAL_EXPIRED', paywall: true });
  await prisma.aiToolTrial.deleteMany({ where: { userId: u.id } });
});

test('admin: +days extends from the current end, a date and unlimited work, revoke stops access and blocks the trial', async () => {
  const admin = await user({ adminRole: 'MANAGER' });
  const u = await user();
  const first = await (await api(admin, `/api/admin/tool-access/users/${u.id}/${TOOL}/extend`, { days: 14 })).json() as { data: { expiresAt: string } };
  const second = await (await api(admin, `/api/admin/tool-access/users/${u.id}/${TOOL}/extend`, { days: 7 })).json() as { data: { expiresAt: string; status: string } };
  expect(new Date(second.data.expiresAt).getTime() - new Date(first.data.expiresAt).getTime()).toBe(7 * DAY);
  expect(second.data.status).toBe('active');

  const until = new Date(Date.now() + 3 * DAY).toISOString();
  const dated = await (await api(admin, `/api/admin/tool-access/users/${u.id}/${TOOL}/extend`, { until })).json() as { data: { expiresAt: string } };
  expect(dated.data.expiresAt).toBe(until);
  expect((await api(admin, `/api/admin/tool-access/users/${u.id}/${TOOL}/extend`, { until: '2020-01-01T00:00:00.000Z' })).status).toBe(400);

  const unlimited = await (await api(admin, `/api/admin/tool-access/users/${u.id}/${TOOL}/extend`, { unlimited: true })).json() as { data: { isUnlimited: boolean; daysLeft: number | null } };
  expect(unlimited.data).toMatchObject({ isUnlimited: true, daysLeft: null });

  const revoked = await api(admin, `/api/admin/tool-access/users/${u.id}/${TOOL}/revoke`, {});
  expect(await revoked.json()).toMatchObject({ data: { status: 'revoked', allowed: false } });
  expect((await api(u, '/api/probe', {})).status).toBe(403);
  const trial = await api(u, `/api/tool-access/${TOOL}/trial`, {});
  expect(trial.status).toBe(403);
  expect(await trial.json()).toMatchObject({ code: 'REVOKED' });

  const list = await (await api(admin, `/api/admin/tool-access/users/${u.id}`)).json() as { data: { tools: { toolKey: string; status: string }[] } };
  expect(list.data.tools.find((t) => t.toolKey === TOOL)?.status).toBe('revoked');
  expect(await prisma.auditLog.count({ where: { performedById: admin.id, action: { startsWith: 'TOOL_ACCESS_' } } })).toBe(5);
});

test('admin: trial settings switch the auto-trial off and change its length; test credits go to the wallet', async () => {
  const admin = await user({ adminRole: 'SUPER_ADMIN' });
  expect((await api(admin, `/api/admin/tool-access/configs/${TOOL}`, { autoTrialEnabled: false, defaultTrialDays: 7, trialCredits: 10 }, 'PUT')).status).toBe(200);
  const u = await user();
  const off = await api(u, `/api/tool-access/${TOOL}/trial`, {});
  expect(off.status).toBe(403);
  expect(await off.json()).toMatchObject({ code: 'TRIAL_DISABLED' });

  await api(admin, `/api/admin/tool-access/configs/${TOOL}`, { autoTrialEnabled: true, defaultTrialDays: 3, trialCredits: 0 }, 'PUT');
  const started = await (await api(u, `/api/tool-access/${TOOL}/trial`, {})).json() as { data: { ecosystem: { daysLeft: number } } };
  expect(started.data.ecosystem.daysLeft).toBe(3);
  expect(await wallet(u.id)).toBe(0);
  await prisma.toolAccessConfig.deleteMany({ where: { toolKey: TOOL } });

  const credits = await api(admin, `/api/admin/tool-access/users/${u.id}/credits`, { credits: 50, toolKey: TOOL });
  expect(await credits.json()).toEqual({ data: { creditBalance: 50 } });
  expect((await api(admin, `/api/admin/tool-access/users/${u.id}/credits`, { credits: 0 })).status).toBe(400);
  expect((await api(admin, `/api/admin/tool-access/configs/${TOOL}`, { autoTrialEnabled: true, defaultTrialDays: 0, trialCredits: 0 }, 'PUT')).status).toBe(400);
});

test('admin: tutorial video link is saved, shown publicly, kept when left out, removed with "", and only https video links pass', async () => {
  const admin = await user({ adminRole: 'SUPER_ADMIN' });
  const put = (body: Record<string, unknown>) => api(admin, `/api/admin/tool-access/configs/${TOOL}`, { autoTrialEnabled: true, defaultTrialDays: 7, trialCredits: 10, ...body }, 'PUT');
  const publicVideo = async () => ((await (await api(null, '/api/tool-access/tools')).json()) as { data: { key: string; tutorialVideoUrl: string | null }[] }).data.find((t) => t.key === TOOL)?.tutorialVideoUrl;

  expect(await publicVideo()).toBeNull();
  expect((await put({ tutorialVideoUrl: 'https://youtu.be/dQw4w9WgXcQ' })).status).toBe(200);
  expect(await publicVideo()).toBe('https://youtu.be/dQw4w9WgXcQ');
  expect((await put({})).status).toBe(200); // left out = keep
  expect(await publicVideo()).toBe('https://youtu.be/dQw4w9WgXcQ');
  expect((await put({ tutorialVideoUrl: 'https://cdn.example.com/guide/dxf.mp4' })).status).toBe(200);
  expect(await publicVideo()).toBe('https://cdn.example.com/guide/dxf.mp4');
  for (const bad of ['http://youtu.be/dQw4w9WgXcQ', 'javascript:alert(1)', 'https://evil.example.com/page', 'https://someone@youtube.com/watch?v=dQw4w9WgXcQ']) {
    expect((await put({ tutorialVideoUrl: bad })).status).toBe(400);
  }
  expect((await put({ tutorialVideoUrl: '' })).status).toBe(200);
  expect(await publicVideo()).toBeNull();
  await prisma.toolAccessConfig.deleteMany({ where: { toolKey: TOOL } });
});

test('admin endpoints refuse a normal user and a visitor', async () => {
  const u = await user();
  const other = await user();
  expect((await api(u, `/api/admin/tool-access/users/${other.id}/${TOOL}/extend`, { unlimited: true })).status).toBe(403);
  expect((await api(u, `/api/admin/tool-access/users/${u.id}/credits`, { credits: 100 })).status).toBe(403);
  expect((await api(null, '/api/admin/tool-access/configs')).status).toBe(401);
  expect(await checkToolAccess(other.id, TOOL)).toMatchObject({ allowed: false, status: 'none' });
});
