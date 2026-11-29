// Self-hosted site analytics: POST /api/track (privacy rules: no ids without
// consent, query strings stripped, bots dropped, admin pages ignored) and the
// SUPER_ADMIN-only /api/admin/analytics/traffic reports (visitors, course
// clicks, flows). Prisma, Zod and the routers are real.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser, createCourse } from '../../test/factories';
import trackRouter from '../track';
import adminAnalyticsRouter from '../admin/adminAnalytics';
import { errorHandler } from '../../middleware/errorHandler';
import { purgeOldAnalyticsEvents } from '../../services/analytics/retention';

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
let server: Server;
let baseUrl: string;
const sessionId = randomUUID();
const visitorId = randomUUID();

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/track', trackRouter);
  app.use('/api/admin/analytics', adminAnalyticsRouter);
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await prisma.analyticsEvent.deleteMany({});
});

afterAll(async () => {
  await prisma.analyticsEvent.deleteMany({});
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  await prisma.$disconnect();
});

async function post(body: unknown, ua: string = DESKTOP_UA, token?: string) {
  return fetch(`${baseUrl}/api/track`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': ua, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}
const get = (path: string, token?: string) =>
  fetch(`${baseUrl}/api/admin/analytics${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

describe('POST /api/track', () => {
  it('rejects a malformed payload with 400', async () => {
    expect((await post({ events: [] })).status).toBe(400);
    expect((await post({ events: [{ type: 'purchase', path: '/' }] })).status).toBe(400);
  });

  it('stores an anonymous view without any ids, query string or full referrer', async () => {
    const res = await post({
      consent: false, visitorId, sessionId, referrer: 'https://www.facebook.com/some/post?x=1',
      events: [{ type: 'page_view', path: '/pricing?email=a@b.c#top' }],
    });
    expect(res.status).toBe(204);
    const row = await prisma.analyticsEvent.findFirstOrThrow({ where: { path: '/pricing' } });
    expect(row.visitorId).toBeNull();
    expect(row.sessionId).toBeNull();
    expect(row.userId).toBeNull();
    expect(row.referrer).toBe('facebook.com');
    expect(row.device).toBe('desktop');
    expect(row.dailyVisitor).toHaveLength(32);
  });

  it('drops bots and admin/api pages', async () => {
    const before = await prisma.analyticsEvent.count();
    await post({ events: [{ type: 'page_view', path: '/bot-page' }] }, 'Googlebot/2.1');
    await post({ events: [{ type: 'page_view', path: '/admin/users' }, { type: 'page_view', path: '/api/x' }] });
    expect(await prisma.analyticsEvent.count()).toBe(before);
  });

  it('with consent keeps session + signed-in user, and derives course view / click ids', async () => {
    const user = await createUser();
    const course = await createCourse({});
    const token = jwt.sign({ userId: user.id, email: user.email, role: user.role }, JWT_SECRET);
    const res = await post({
      consent: true, visitorId, sessionId,
      events: [
        { type: 'page_view', path: '/' },
        { type: 'click', path: '/', target: `/courses/${course.id}?ref=card` },
        { type: 'page_view', path: `/courses/${course.id}` },
        { type: 'page_view', path: '/cart' },
      ],
    }, DESKTOP_UA, token);
    expect(res.status).toBe(204);
    const click = await prisma.analyticsEvent.findFirstOrThrow({ where: { type: 'click', sessionId } });
    expect(click.courseId).toBe(course.id);
    expect(click.target).toBe(`/courses/${course.id}`);
    expect(click.userId).toBe(user.id);
    const view = await prisma.analyticsEvent.findFirstOrThrow({ where: { type: 'page_view', path: `/courses/${course.id}` } });
    expect(view.courseId).toBe(course.id);
  });
});

describe('GET /api/admin/analytics/traffic*', () => {
  it('requires a SUPER_ADMIN', async () => {
    expect((await get('/traffic')).status).toBe(401);
    const learner = await createUser();
    const token = jwt.sign({ userId: learner.id, email: learner.email, role: learner.role }, JWT_SECRET);
    expect((await get('/traffic', token)).status).toBe(403);
  });

  it('reports visitors, course funnel and page-to-page flow', async () => {
    const admin = await createUser({ adminRole: 'SUPER_ADMIN' });
    const token = jwt.sign({ userId: admin.id, email: admin.email, role: admin.role }, JWT_SECRET);
    expect((await get('/traffic?days=0', token)).status).toBe(400);

    const body = (await (await get('/traffic?days=7', token)).json()) as { data: any };
    const d = body.data;
    expect(d.totals.pageViews).toBeGreaterThanOrEqual(4);
    expect(d.totals.clicks).toBeGreaterThanOrEqual(1);
    expect(d.totals.consentedSessions).toBe(1);
    expect(d.topCourses[0]).toMatchObject({ views: 1, clicks: 1, enrollments: 0 });
    expect(typeof d.topCourses[0].title).toBe('string');
    expect(d.flows.some((f: any) => f.from === '/' && f.to.startsWith('/courses/'))).toBe(true);
    expect(d.devices[0].device).toBe('desktop');

    const sessions = (await (await get('/traffic/sessions?days=7', token)).json()) as { data: any[] };
    expect(sessions.data[0]).toMatchObject({ sessionId, events: 4 });
    expect(sessions.data[0].user.email).toMatch(/@cdc\.test$/);
    const trail = (await (await get(`/traffic/sessions/${sessionId}`, token)).json()) as { data: any[] };
    expect(trail.data.map((e) => e.type)).toEqual(['page_view', 'click', 'page_view', 'page_view']);
    expect((await get('/traffic/sessions/x', token)).status).toBe(400);
  });
});

describe('retention', () => {
  it('purges events older than 180 days only', async () => {
    await prisma.analyticsEvent.create({ data: { type: 'page_view', path: '/old', dailyVisitor: 'x'.repeat(32), createdAt: new Date(Date.now() - 181 * 86400000) } });
    const removed = await purgeOldAnalyticsEvents();
    expect(removed).toBe(1);
    expect(await prisma.analyticsEvent.count({ where: { path: '/old' } })).toBe(0);
    expect(await prisma.analyticsEvent.count()).toBeGreaterThan(0);
  });
});
