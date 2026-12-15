// "Lego Aia" Code Studio hand-in: POST /api/personal-courses/lessons/:lessonId/code-submission. Drafts stay in the browser
// (localStorage); only an explicit submit is stored, at most 150 KB of html + css + js, on an opened lesson of the caller's own,
// learnable course. Real routes and database; the lesson model is mocked (no network). Course building is covered in
// personalCourses.test.ts - this file only builds what it needs.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import personalCoursesRoutes from '../personalCourses';
import { errorHandler } from '../../middleware/errorHandler';
import { callTextModel } from '../../services/ai/aiAgentService';
import { clearKnowledgeIndex } from '../../services/knowledgeBase';

jest.mock('../../services/ai/aiAgentService', () => ({ ...jest.requireActual('../../services/ai/aiAgentService'), callTextModel: jest.fn() }));
const textModel = jest.mocked(callTextModel);

type User = Awaited<ReturnType<typeof createUser>>;
const users: string[] = [];
const MARK = `zc${Date.now().toString(36)}`;
const DAY = 24 * 3600 * 1000;
let server: Server;
let base: string;
let n = 0;

const outlineJson = { title: 'Web basics', summary: 's', modules: [{ title: 'HTML', summary: 's', lessons: [{ title: 'Tags', objective: 'o1', minutes: 30 }, { title: 'Forms', objective: 'o2', minutes: 30 }] }] };
const lessonJson = { explanation: 'EXPLANATION '.repeat(10), keyPoints: ['point'], practice: { title: 'Build a card', instructions: 'Write HTML and CSS for a card.', deliverable: 'a card' }, quiz: [{ question: 'Q1?', options: ['a', 'b'], correctIndex: 1, explanation: 'b' }, { question: 'Q2?', options: ['a', 'b'], correctIndex: 0, explanation: 'a' }] };

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  // The same body limit server.ts sets for this path: 150 KB of code is bigger than the 100 KB default once JSON-escaped.
  app.use(/^\/api\/personal-courses\/lessons\/[^/]+\/code-submission\/?$/, express.json({ limit: '600kb' }));
  app.use(express.json());
  app.use('/api/personal-courses', personalCoursesRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.personalCourse.deleteMany({ where: { userId: { in: users } } });
  await prisma.mentorUsageDay.deleteMany({ where: { studentId: { in: users } } });
  await prisma.mentorAiUsage.deleteMany({ where: { userId: { in: users } } });
  await prisma.learningPass.deleteMany({ where: { userId: { in: users } } });
  await prisma.aiaKnowledgeGap.deleteMany({ where: { topic: { contains: MARK } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});
beforeEach(() => {
  clearKnowledgeIndex();
  textModel.mockReset();
  textModel.mockImplementation((async (prompt: string, _t?: number, _x?: unknown, o?: { onUsage?: (u: { promptTokens: number; completionTokens: number }) => void }) => {
    o?.onUsage?.({ promptTokens: 100, completionTokens: 100 });
    if (prompt.includes('Design exactly')) return JSON.stringify(outlineJson);
    if (prompt.includes('ONE lesson')) return JSON.stringify(lessonJson);
    throw new Error(`unexpected prompt: ${prompt.slice(0, 60)}`);
  }) as typeof callTextModel);
});

async function learner(): Promise<User> {
  const u = await createUser({ role: 'Student' });
  users.push(u.id);
  await prisma.learningPass.create({ data: { userId: u.id, kind: 'MONTHLY_30_DAY', endsAt: new Date(Date.now() + 30 * DAY), startsAt: new Date(Date.now() - 1000) } });
  return u;
}
function call(user: User | null, method: string, path: string, body?: unknown) {
  const token = user ? jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' }) : null;
  return fetch(`${base}/api/personal-courses${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.91.${++n % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
async function firstLesson(u: User): Promise<string> {
  const built = await (await call(u, 'POST', '/', { goal: `Learn web programming ${MARK}`, experienceLevel: 'NONE', urgency: 'NOW', language: 'ka', priority: 'FOCUS_NOW' })).json() as any;
  const detail = (await (await call(u, 'GET', `/${built.data.course.id}`)).json() as any).data;
  return detail.modules[0].lessons[0].id as string;
}
const code = { html: '<h1 class="t">გამარჯობა</h1>', css: '.t { color: red; }', js: 'console.log("hi")' };

describe('Code Studio hand-in', () => {
  it('needs an opened lesson; then stores the code once per submit (overwritten by the next) and the lesson shows when', async () => {
    const me = await learner();
    const lessonId = await firstLesson(me);
    expect((await call(me, 'POST', `/lessons/${lessonId}/code-submission`, code)).status).toBe(409);

    await call(me, 'POST', `/lessons/${lessonId}/open`, {});
    const res = await call(me, 'POST', `/lessons/${lessonId}/code-submission`, code);
    expect(res.status).toBe(200);
    const body = (await res.json() as any).data;
    expect(body.bytes).toBe(Buffer.byteLength(code.html + code.css + code.js, 'utf8'));

    await call(me, 'POST', `/lessons/${lessonId}/code-submission`, { ...code, js: '' });
    const row = await prisma.personalCourseLesson.findUniqueOrThrow({ where: { id: lessonId } });
    expect(row.codeSubmission).toMatchObject({ html: code.html, css: code.css, js: '' });
    expect(row.codeSubmittedAt).not.toBeNull();
    const view = (await (await call(me, 'GET', `/lessons/${lessonId}`)).json() as any).data;
    expect(view.lesson.codeSubmittedAt).toBe(row.codeSubmittedAt!.toISOString());
    expect(JSON.stringify(view)).not.toContain('console.log'); // the code itself is not sent back with the lesson
  });

  it('accepts up to 150 KB of code and refuses more, an empty hand-in, an unknown field or a missing one (400, nothing stored)', async () => {
    const me = await learner();
    const lessonId = await firstLesson(me);
    await call(me, 'POST', `/lessons/${lessonId}/open`, {});
    const limit = 150 * 1024;
    // Georgian letters are 3 bytes each in UTF-8: the limit counts bytes, not characters.
    const ok = await call(me, 'POST', `/lessons/${lessonId}/code-submission`, { html: 'ა'.repeat(25 * 1024), css: 'a'.repeat(limit - 75 * 1024), js: '' });
    expect(ok.status).toBe(200);
    await prisma.personalCourseLesson.update({ where: { id: lessonId }, data: { codeSubmission: Prisma.DbNull, codeSubmittedAt: null } });

    const tooBig = await call(me, 'POST', `/lessons/${lessonId}/code-submission`, { html: 'ა'.repeat(25 * 1024), css: 'a'.repeat(limit - 75 * 1024 + 1), js: '' });
    expect(tooBig.status).toBe(400);
    expect((await call(me, 'POST', `/lessons/${lessonId}/code-submission`, { html: '  ', css: '', js: '' })).status).toBe(400);
    expect((await call(me, 'POST', `/lessons/${lessonId}/code-submission`, { ...code, extra: 1 })).status).toBe(400);
    expect((await call(me, 'POST', `/lessons/${lessonId}/code-submission`, { html: 'x' })).status).toBe(400);
    expect((await prisma.personalCourseLesson.findUniqueOrThrow({ where: { id: lessonId } })).codeSubmittedAt).toBeNull();
  });

  it('someone else\'s lesson is a plain 404 and nothing is stored; no login is a 401', async () => {
    const owner = await learner();
    const stranger = await learner();
    const lessonId = await firstLesson(owner);
    await call(owner, 'POST', `/lessons/${lessonId}/open`, {});
    expect((await call(null, 'POST', `/lessons/${lessonId}/code-submission`, code)).status).toBe(401);
    expect((await call(stranger, 'POST', `/lessons/${lessonId}/code-submission`, code)).status).toBe(404);
    expect((await prisma.personalCourseLesson.findUniqueOrThrow({ where: { id: lessonId } })).codeSubmittedAt).toBeNull();
  });
});
