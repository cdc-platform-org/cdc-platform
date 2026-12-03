// Funnel: the free 7-day learning trial (one per account, enforced by the database), what it opens (one course + the text AI mentor, no
// certification), what a pass opens, what happens when it ends (progress stays, access stops), the small daily mentor limits of a trial,
// and the monthly AI budget ledger (35 GEL per learner). Real routes and database; no network, no model.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import courseRoutes from '../courses';
import learningTrialRoutes from '../learningTrial';
import { errorHandler } from '../../middleware/errorHandler';
import { MENTOR_MONTHLY_AI_CAP_GEL, MENTOR_MONTHLY_AI_CAP_MICRO_USD, USD_TO_GEL, costMicroUsd } from '../../config/aiCostBudget';
import { assertWithinMonthlyBudget, mentorBudgetStatus, monthStartUtc, recordMentorAiUsage } from '../../services/courseMentorAgent/aiCostLedger';
import { DAILY_LIMITS, consumeUsage, dailyLimitsFor } from '../../services/courseMentorAgent/usageLimits';
import { TRIAL_DAILY_MENTOR_LIMITS } from '../../services/learning/learningTrialService';
import { chatWithMain } from '../../services/courseMentorAgent/mentorModels';
import { callAzureChatCompletionFull } from '../../services/ai/azureChatCompletionService';

jest.mock('../../services/ai/azureChatCompletionService', () => ({ ...jest.requireActual('../../services/ai/azureChatCompletionService'), callAzureChatCompletionFull: jest.fn() }));
const azureChat = jest.mocked(callAzureChatCompletionFull);

type User = Awaited<ReturnType<typeof createUser>>;
const users: string[] = [];
const courses: string[] = [];
let server: Server;
let base: string;
let n = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/courses', courseRoutes);
  app.use('/api/learning-trial', learningTrialRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.mentorUsageDay.deleteMany({ where: { studentId: { in: users } } });
  await prisma.mentorAiUsage.deleteMany({ where: { userId: { in: users } } });
  await prisma.learningPass.deleteMany({ where: { userId: { in: users } } });
  await prisma.learningTrial.deleteMany({ where: { userId: { in: users } } });
  await prisma.lessonProgress.deleteMany({ where: { userId: { in: users } } });
  await prisma.courseEnrollment.deleteMany({ where: { userId: { in: users } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

async function person() {
  const u = await createUser({ role: 'Student' });
  users.push(u.id);
  return u;
}
function call(user: User | null, method: string, path: string, body?: unknown) {
  const token = user ? jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' }) : null;
  return fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.80.${++n % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const json = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;

async function course(title = 'Trial course', status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
  const c = await prisma.course.create({
    data: { title, description: 'd', category: 'Design', lessons: [], originalPrice: 0, status, sections: { create: [{ title: 'S1', order: 1, lessons: { create: [{ title: 'L1', order: 1 }] } }] } },
    include: { sections: { include: { lessons: true } } },
  });
  courses.push(c.id);
  return c;
}
const DAY = 24 * 3600 * 1000;

describe('POST /api/learning-trial/activate: one trial per account', () => {
  it('needs login; the user comes from the token, never from the body', async () => {
    expect((await call(null, 'POST', '/learning-trial/activate', {})).status).toBe(401);
    expect((await call(null, 'GET', '/learning-trial/status')).status).toBe(401);
    const me = await person();
    const other = await person();
    const res = await call(me, 'POST', '/learning-trial/activate', { userId: other.id });
    expect(res.status).toBe(201);
    expect(await prisma.learningTrial.count({ where: { userId: other.id } })).toBe(0);
    expect(await prisma.learningTrial.count({ where: { userId: me.id } })).toBe(1);
  });

  it('starts a 7-day trial on the chosen published course and reports the days left', async () => {
    const me = await person();
    const c = await course();
    const res = await call(me, 'POST', '/learning-trial/activate', { courseId: c.id, source: 'diagnostic' });
    expect(res.status).toBe(201);
    const { data } = await json<{ data: { state: string; daysLeft: number; courseId: string; canActivate: boolean } }>(res);
    expect(data).toMatchObject({ state: 'ACTIVE', daysLeft: 7, courseId: c.id, canActivate: false });
    expect(await prisma.learningTrial.findUniqueOrThrow({ where: { userId: me.id } })).toMatchObject({ courseId: c.id, source: 'diagnostic' });
    const status = await json<{ data: { state: string } }>(await call(me, 'GET', '/learning-trial/status'));
    expect(status.data.state).toBe('ACTIVE');
  });

  it('a second activation never works: not by clicking again, not for another course, not after the first one ended', async () => {
    const me = await person();
    const a = await course('First');
    const b = await course('Second');
    expect((await call(me, 'POST', '/learning-trial/activate', { courseId: a.id })).status).toBe(201);
    for (const body of [{ courseId: a.id }, { courseId: b.id }, {}]) {
      const again = await call(me, 'POST', '/learning-trial/activate', body);
      expect(again.status).toBe(409);
      expect((await json<{ code: string }>(again)).code).toBe('TRIAL_ALREADY_USED');
    }
    await prisma.learningTrial.update({ where: { userId: me.id }, data: { endsAt: new Date(Date.now() - DAY) } });
    expect((await call(me, 'POST', '/learning-trial/activate', { courseId: b.id })).status).toBe(409);
    expect(await prisma.learningTrial.count({ where: { userId: me.id } })).toBe(1);
  });

  it('two clicks at the same moment start exactly one trial (the unique index decides)', async () => {
    const me = await person();
    const c = await course();
    const statuses = (await Promise.all([1, 2, 3].map(() => call(me, 'POST', '/learning-trial/activate', { courseId: c.id })))).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
    expect(await prisma.learningTrial.count({ where: { userId: me.id } })).toBe(1);
  });

  it('refuses a draft or unknown course, a bad body, and a course the learner already owns', async () => {
    const me = await person();
    const draft = await course('Draft', 'DRAFT');
    expect((await call(me, 'POST', '/learning-trial/activate', { courseId: draft.id })).status).toBe(404);
    expect((await call(me, 'POST', '/learning-trial/activate', { courseId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
    expect((await call(me, 'POST', '/learning-trial/activate', { courseId: 'not-a-uuid' })).status).toBe(400);
    const owned = await course('Owned');
    await prisma.courseEnrollment.create({ data: { userId: me.id, courseId: owned.id } });
    const res = await call(me, 'POST', '/learning-trial/activate', { courseId: owned.id });
    expect(res.status).toBe(409);
    expect((await json<{ code: string }>(res)).code).toBe('ALREADY_ENROLLED');
    expect(await prisma.learningTrial.count({ where: { userId: me.id } })).toBe(0); // a refused attempt does not burn the trial
  });

  it('status: NONE before, ACTIVE with the days left, EXPIRED after', async () => {
    const me = await person();
    const c = await course();
    expect((await json<{ data: { state: string; canActivate: boolean } }>(await call(me, 'GET', '/learning-trial/status'))).data).toMatchObject({ state: 'NONE', canActivate: true });
    await call(me, 'POST', '/learning-trial/activate', { courseId: c.id });
    await prisma.learningTrial.update({ where: { userId: me.id }, data: { endsAt: new Date(Date.now() + 4.2 * DAY) } });
    expect((await json<{ data: { daysLeft: number } }>(await call(me, 'GET', '/learning-trial/status'))).data.daysLeft).toBe(5);
    await prisma.learningTrial.update({ where: { userId: me.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    expect((await json<{ data: { state: string; daysLeft: number; canActivate: boolean } }>(await call(me, 'GET', '/learning-trial/status'))).data).toMatchObject({ state: 'EXPIRED', daysLeft: 0, canActivate: false });
  });
});

describe('what the trial and the passes open', () => {
  it('the trial opens ONLY the chosen course; progress is kept and access stops when it ends', async () => {
    const me = await person();
    const chosen = await course('Chosen');
    const other = await course('Other');
    await call(me, 'POST', '/learning-trial/activate', { courseId: chosen.id });
    expect((await call(me, 'GET', `/courses/${chosen.id}/curriculum`)).status).toBe(200);
    expect((await call(me, 'GET', `/courses/${other.id}/curriculum`)).status).toBe(403);
    const lessonId = chosen.sections[0].lessons[0].id;
    expect((await call(me, 'POST', `/courses/lessons/${lessonId}/progress`, { completed: true })).status).toBe(200);
    expect((await call(me, 'GET', `/courses/${chosen.id}/progress`)).status).toBe(200);

    await prisma.learningTrial.update({ where: { userId: me.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    expect((await call(me, 'GET', `/courses/${chosen.id}/curriculum`)).status).toBe(403);
    expect(await prisma.lessonProgress.count({ where: { userId: me.id, lessonId, completed: true } })).toBe(1); // nothing was deleted
  });

  it('the exam and the certificate are not part of the trial or of the 7-day pass, but are part of the monthly pass', async () => {
    const trialUser = await person();
    const paygUser = await person();
    const monthlyUser = await person();
    const c = await course('Certified');
    await call(trialUser, 'POST', '/learning-trial/activate', { courseId: c.id });
    await prisma.learningPass.create({ data: { userId: paygUser.id, kind: 'PAYG_7_DAY', courseId: c.id, endsAt: new Date(Date.now() + 7 * DAY) } });
    await prisma.learningPass.create({ data: { userId: monthlyUser.id, kind: 'MONTHLY_30_DAY', endsAt: new Date(Date.now() + 30 * DAY) } });
    for (const user of [trialUser, paygUser]) {
      const res = await call(user, 'GET', `/courses/${c.id}/certificate`);
      expect(res.status).toBe(403);
      expect((await json<{ code: string }>(res)).code).toBe('CERTIFICATION_NOT_INCLUDED');
      expect((await call(user, 'GET', `/courses/${c.id}/exam/status`)).status).toBe(403);
      expect((await call(user, 'GET', `/courses/${c.id}/curriculum`)).status).toBe(200); // learning itself is open
    }
    const monthly = await call(monthlyUser, 'GET', `/courses/${c.id}/certificate`);
    expect(monthly.status).not.toBe(403); // reaches the real handler (404: not certified yet), not the pass gate
  });

  it('passes: the 7-day pass opens its own course only, the monthly pass opens every course, an ended pass opens nothing', async () => {
    const payg = await person();
    const monthly = await person();
    const a = await course('A');
    const b = await course('B');
    await prisma.learningPass.create({ data: { userId: payg.id, kind: 'PAYG_7_DAY', courseId: a.id, endsAt: new Date(Date.now() + 7 * DAY) } });
    expect((await call(payg, 'GET', `/courses/${a.id}/curriculum`)).status).toBe(200);
    expect((await call(payg, 'GET', `/courses/${b.id}/curriculum`)).status).toBe(403);
    await prisma.learningPass.create({ data: { userId: monthly.id, kind: 'MONTHLY_30_DAY', endsAt: new Date(Date.now() + 30 * DAY) } });
    for (const c of [a, b]) expect((await call(monthly, 'GET', `/courses/${c.id}/curriculum`)).status).toBe(200);
    await prisma.learningPass.updateMany({ where: { userId: { in: [payg.id, monthly.id] } }, data: { endsAt: new Date(Date.now() - 1000) } });
    expect((await call(payg, 'GET', `/courses/${a.id}/curriculum`)).status).toBe(403);
    expect((await call(monthly, 'GET', `/courses/${b.id}/curriculum`)).status).toBe(403);
  });
});

describe('AI mentor limits during the trial', () => {
  it('a trial-only learner gets the small daily caps with no gpt-4o escalation; a paid pass restores the normal ones', async () => {
    const me = await person();
    const c = await course();
    await call(me, 'POST', '/learning-trial/activate', { courseId: c.id });
    expect(await dailyLimitsFor(me.id)).toEqual(TRIAL_DAILY_MENTOR_LIMITS);
    expect(TRIAL_DAILY_MENTOR_LIMITS.messages).toBeGreaterThanOrEqual(15);
    expect(TRIAL_DAILY_MENTOR_LIMITS.messages).toBeLessThanOrEqual(20);
    await expect(consumeUsage(me.id, 'escalations')).rejects.toMatchObject({ status: 429, code: 'NOT_IN_PLAN' });
    for (let i = 0; i < TRIAL_DAILY_MENTOR_LIMITS.messages; i++) await consumeUsage(me.id, 'messages');
    await expect(consumeUsage(me.id, 'messages')).rejects.toMatchObject({ status: 429, code: 'DAILY_LIMIT' });
    await prisma.learningPass.create({ data: { userId: me.id, kind: 'PAYG_7_DAY', courseId: c.id, endsAt: new Date(Date.now() + 7 * DAY) } });
    expect(await dailyLimitsFor(me.id)).toEqual(DAILY_LIMITS);
  });

  it('a learner with no trial keeps the normal limits', async () => {
    expect(await dailyLimitsFor((await person()).id)).toEqual(DAILY_LIMITS);
  });
});

describe('the monthly AI budget ledger', () => {
  it('prices real token counts at list prices and keeps the cap at 35 GEL', async () => {
    expect(costMicroUsd('mini', 1_000_000, 0)).toBe(150_000);
    expect(costMicroUsd('main', 0, 1_000_000)).toBe(10_000_000);
    expect(MENTOR_MONTHLY_AI_CAP_GEL).toBe(35);
    expect((MENTOR_MONTHLY_AI_CAP_MICRO_USD / 1_000_000) * USD_TO_GEL).toBeCloseTo(35, 1);
  });

  it('refuses every AI action once the month is used up, and only this month counts', async () => {
    const me = await person();
    const meter = { userId: me.id, kind: 'CHAT' as const };
    await assertWithinMonthlyBudget(me.id);
    // last month's spending does not count
    await prisma.mentorAiUsage.create({ data: { userId: me.id, kind: 'CHAT_MAIN', model: 'main', costMicroUsd: MENTOR_MONTHLY_AI_CAP_MICRO_USD * 2, createdAt: new Date(monthStartUtc().getTime() - DAY) } });
    await assertWithinMonthlyBudget(me.id);
    expect((await mentorBudgetStatus(me.id)).exhausted).toBe(false);
    // this month: just below, then over
    await recordMentorAiUsage(meter, 'main', 'main', { promptTokens: 1_000_000, completionTokens: 500_000 }); // $7.50 = 20.25 GEL
    await assertWithinMonthlyBudget(me.id);
    const half = await mentorBudgetStatus(me.id);
    expect(half.usedGel).toBeCloseTo(20.25, 1);
    expect(half.remainingGel).toBeCloseTo(14.75, 1);
    await recordMentorAiUsage(meter, 'main', 'main', { promptTokens: 1_000_000, completionTokens: 500_000 }); // $15 = 40.5 GEL in total
    await expect(assertWithinMonthlyBudget(me.id)).rejects.toMatchObject({ status: 429, code: 'MONTHLY_AI_BUDGET' });
    await expect(consumeUsage(me.id, 'messages')).rejects.toMatchObject({ status: 429, code: 'MONTHLY_AI_BUDGET' });
    expect((await mentorBudgetStatus(me.id)).exhausted).toBe(true);
  });

  it('a metered model call writes the provider\'s real token counts (or an estimate when the provider reports none)', async () => {
    const me = await person();
    azureChat.mockResolvedValueOnce({ content: 'answer', usage: { promptTokens: 1200, completionTokens: 300 } });
    expect(await chatWithMain([{ role: 'user', content: 'hello' }], 500, { userId: me.id, kind: 'CHAT' })).toBe('answer');
    azureChat.mockResolvedValueOnce({ content: 'x'.repeat(250) });
    await chatWithMain([{ role: 'user', content: 'y'.repeat(500) }], 500, { userId: me.id, kind: 'TASK' });
    const rows = await prisma.mentorAiUsage.findMany({ where: { userId: me.id }, orderBy: { createdAt: 'asc' } });
    expect(rows[0]).toMatchObject({ kind: 'CHAT_MAIN', promptTokens: 1200, completionTokens: 300, costMicroUsd: costMicroUsd('main', 1200, 300) });
    expect(rows[1]).toMatchObject({ kind: 'TASK_MAIN', promptTokens: 200, completionTokens: 100 }); // 500/2.5 and 250/2.5
    // without a meter nothing is written
    azureChat.mockResolvedValueOnce({ content: 'z', usage: { promptTokens: 5, completionTokens: 5 } });
    await chatWithMain([{ role: 'user', content: 'no meter' }]);
    expect(await prisma.mentorAiUsage.count({ where: { userId: me.id } })).toBe(2);
  });
});
