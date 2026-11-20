// Educator Hub tools + "My materials": AI mocked, real DB. Covers trial
// metering, the 300-char journal comment limit, year-plan hours, material
// saving and owner-only access.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import toolsRouter from '../educatorHubTools';
import materialsRouter from '../educatorHubMaterials';
import digitalToolsRouter from '../digitalTools';
import { errorHandler } from '../../middleware/errorHandler';
import { callTextModel } from '../../services/ai/aiAgentService';
import { clampComment, normalizeHours } from '../../services/educator/educatorToolsService';

jest.mock('../../services/ai/aiAgentService', () => ({ ...jest.requireActual('../../services/ai/aiAgentService'), callTextModel: jest.fn(), isAiAgentConfigured: () => true }));
const ai = jest.mocked(callTextModel);

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base: string;
let n = 0;
const users: string[] = [];
beforeAll(async () => {
  const app = express(); app.set('trust proxy', true); app.use(express.json({ limit: '1mb' }));
  app.use('/api/educator-hub/tools', toolsRouter); app.use('/api/educator-hub/materials', materialsRouter); app.use('/api/digital-tools', digitalToolsRouter); app.use(errorHandler);
  server = await new Promise<Server>(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await prisma.teacherMaterial.deleteMany({ where: { userId: { in: users } } });
  await prisma.educatorGeneration.deleteMany({ where: { userId: { in: users } } });
  await prisma.aiToolTrial.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});
async function teacher() { const u = await createUser({ role: 'Student' }); users.push(u.id); return u; }
async function call(user: User, method: string, path: string, body?: unknown) {
  const token = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.10.${++n % 250}`, Authorization: `Bearer ${token}` }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}

test('pure helpers: hours add up exactly, comments respect the 300-char limit', () => {
  const themes = normalizeHours([{ title: 'a', hours: 10, concepts: [], outcomes: [], complexTasks: [] }, { title: 'b', hours: 10, concepts: [], outcomes: [], complexTasks: [] }, { title: 'c', hours: 7, concepts: [], outcomes: [], complexTasks: [] }], 68);
  expect(themes.reduce((s, t) => s + t.hours, 0)).toBe(68);
  const long = 'ნიკამ კარგად იმუშავა. '.repeat(30);
  expect(clampComment(long).length).toBeLessThanOrEqual(300);
  expect(clampComment(long).endsWith('.')).toBe(true);
});

test('tools need access, spend one trial generation each and save to My materials', async () => {
  const user = await teacher();
  const locked = await call(user, 'POST', '/api/educator-hub/tools/journal-comments', { language: 'ka', students: [{ name: 'ნიკა', score: '8' }] });
  expect(locked.status).toBe(403);
  expect((await call(user, 'POST', '/api/digital-tools/educator-hub/trial', {})).status).toBe(201);

  ai.mockResolvedValueOnce(JSON.stringify({ comments: [{ name: 'ნიკა', comment: 'კ'.repeat(400) }, { name: 'ანა', comment: 'ანამ ძალიან კარგად წაიკითხა ლექსი. შემდეგ ჯერზე ყურადღება მიაქციოს პაუზებს.' }] }));
  const res = await call(user, 'POST', '/api/educator-hub/tools/journal-comments', { language: 'ka', subject: 'ქართული', students: [{ name: 'ნიკა', score: '8' }, { name: 'ანა', score: '10' }] });
  expect(res.status).toBe(200);
  const json = await res.json() as { data: { comments: { name: string; comment: string }[] }; materialId: string };
  expect(json.data.comments.map(c => c.name)).toEqual(['ნიკა', 'ანა']);
  expect(json.data.comments.every(c => c.comment.length <= 300)).toBe(true);
  expect(json.materialId).toBeTruthy();

  ai.mockResolvedValueOnce(JSON.stringify({ title: 'გეგმა', themes: [{ title: 'I', hours: 30, concepts: ['c'], outcomes: ['o'], complexTasks: ['t'] }, { title: 'II', hours: 30, concepts: [], outcomes: [], complexTasks: [] }] }));
  const plan = await call(user, 'POST', '/api/educator-hub/tools/year-plan', { language: 'ka', subject: 'ქართული', grade: '7', weeks: 34, hoursPerWeek: 4 });
  const planJson = await plan.json() as { data: { totalHours: number; themes: { hours: number }[]; markdown: string } };
  expect(planJson.data.totalHours).toBe(136);
  expect(planJson.data.themes.reduce((s, t) => s + t.hours, 0)).toBe(136);
  expect(planJson.data.markdown).toContain('| თემა | საათი |');

  const trial = await prisma.aiToolTrial.findUnique({ where: { userId_toolKey: { userId: user.id, toolKey: 'educator-hub' } } });
  expect(trial?.usedUnits).toBe(2);

  // An invalid form is rejected before the meter: no unit spent.
  expect((await call(user, 'POST', '/api/educator-hub/tools/worksheet', { language: 'ka', subject: 'x', grade: '5', topic: 'y', exerciseTypes: [], count: 5, difficulty: 'EASY' })).status).toBe(400);
  expect((await prisma.aiToolTrial.findUnique({ where: { userId_toolKey: { userId: user.id, toolKey: 'educator-hub' } } }))?.usedUnits).toBe(2);
});

test('My materials: list, search, edit, duplicate, delete — owner only', async () => {
  const owner = await teacher();
  const other = await teacher();
  const created = await call(owner, 'POST', '/api/educator-hub/materials', { type: 'WORKSHEET', title: 'წილადები', subject: 'მათემატიკა', grade: '5', body: '# სამუშაო ფურცელი' });
  expect(created.status).toBe(201);
  const { data: { id } } = await created.json() as { data: { id: string } };
  const listed = await (await call(owner, 'GET', '/api/educator-hub/materials?q=წილად')).json() as { data: { items: { id: string }[]; total: number } };
  expect(listed.data.items.map(i => i.id)).toContain(id);
  expect((await call(other, 'GET', `/api/educator-hub/materials/${id}`)).status).toBe(404);
  expect((await call(other, 'DELETE', `/api/educator-hub/materials/${id}`)).status).toBe(404);
  expect((await call(other, 'PATCH', `/api/educator-hub/materials/${id}`, { title: 'Not mine' })).status).toBe(404);
  expect((await call(other, 'POST', `/api/educator-hub/materials/${id}/duplicate`, {})).status).toBe(404);
  const patched = await (await call(owner, 'PATCH', `/api/educator-hub/materials/${id}`, { title: 'წილადები — ვარიანტი 2' })).json() as { data: { title: string } };
  expect(patched.data.title).toBe('წილადები — ვარიანტი 2');
  const copy = await (await call(owner, 'POST', `/api/educator-hub/materials/${id}/duplicate`, { suffix: '(ასლი)' })).json() as { data: { id: string; title: string } };
  expect(copy.data.title).toContain('(ასლი)');
  expect((await call(owner, 'DELETE', `/api/educator-hub/materials/${id}`)).status).toBe(204);
  expect((await call(owner, 'GET', `/api/educator-hub/materials/${id}`)).status).toBe(404);
});

test('materials accept cleared JSON content and normalize fractional page numbers', async () => {
  const user = await teacher();
  const created = await call(user, 'POST', '/api/educator-hub/materials', { type: 'YEAR_PLAN', title: 'Plan', body: 'Draft', content: null });
  expect(created.status).toBe(201);
  const { data: { id } } = await created.json() as { data: { id: string } };
  const patched = await call(user, 'PATCH', `/api/educator-hub/materials/${id}`, { content: null });
  expect(patched.status).toBe(200);
  expect((await patched.json() as { data: { content: unknown } }).data.content).toBeNull();
  const listed = await call(user, 'GET', '/api/educator-hub/materials?page=1.5');
  expect(listed.status).toBe(200);
  expect((await listed.json() as { data: { page: number } }).data.page).toBe(1);
  expect((await call(user, 'POST', '/api/educator-hub/materials', { type: 'TEST', title: 'Too big', body: 'Draft', content: 'x'.repeat(400_001) })).status).toBe(400);
});

test('mismatched journal feedback fails without saving or spending the teacher trial', async () => {
  const user = await teacher();
  await call(user, 'POST', '/api/digital-tools/educator-hub/trial', {});
  ai.mockResolvedValueOnce(JSON.stringify({ comments: [{ name: 'Other student', comment: 'Unrelated feedback' }] }));
  const response = await call(user, 'POST', '/api/educator-hub/tools/journal-comments', { language: 'ka', students: [{ name: 'ნიკა' }] });
  expect(response.status).toBe(502);
  // Refunding runs on the response finish event.
  let usedUnits = 1;
  for (let attempt = 0; attempt < 50 && usedUnits !== 0; attempt++) {
    usedUnits = (await prisma.aiToolTrial.findUnique({ where: { userId_toolKey: { userId: user.id, toolKey: 'educator-hub' } } }))!.usedUnits;
    if (usedUnits !== 0) await new Promise(resolve => setTimeout(resolve, 20));
  }
  expect(usedUnits).toBe(0);
  expect(await prisma.teacherMaterial.count({ where: { userId: user.id } })).toBe(0);
});
