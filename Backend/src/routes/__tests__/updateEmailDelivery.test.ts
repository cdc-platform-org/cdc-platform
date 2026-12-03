/**
 * Automatic update e-mails: who gets them, that one event is never sent twice, and how the queue behaves under
 * failure and concurrency. The mail provider is mocked at the sender boundary; everything else (routes, queue,
 * database, templates) is real. Runs against the real test Postgres (see test/setupEnv.ts).
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import catalogRouter from '../courses/catalog';
import adminLiveTrainingsRouter from '../admin/adminLiveTrainings';
import adminAnnouncementsRouter from '../admin/adminUpdateAnnouncements';
import cronRouter from '../cron';
import { errorHandler } from '../../middleware/errorHandler';
import { canSendUpdateEmails, sendUpdateEmail } from '../../services/updateNotifications/sender';
import {
  drainUpdateNotifications,
  notifyCoursePublished,
  notifyLiveTrainingPublished,
} from '../../services/updateNotifications';
import { buildEventKey } from '../../services/updateNotifications/events';
import { enqueueEvent, processDue } from '../../services/updateNotifications/queue';
import { buildUpdateEmail } from '../../services/updateNotifications/template';
import { UPDATE_LOCALES } from '../../services/updateNotifications/locales';
import { UPDATE_COPY, ORG_NAME, ORG_DOMAIN } from '../../services/updateNotifications/copy';
import { verifyUnsubscribeToken } from '../../services/updateNotifications/unsubscribeToken';

jest.mock('../../services/ai/aiAgentService', () => ({
  callTextModel: jest.fn(), isAiAgentConfigured: jest.fn(),
  AiAgentError: class AiAgentError extends Error { constructor(public status: number, message: string) { super(message); } },
}));
jest.mock('../../services/integrations/imageStorage', () => ({ uploadImage: jest.fn().mockResolvedValue('https://cdn.example.test/x.png') }));
jest.mock('../../services/updateNotifications/sender', () => ({ sendUpdateEmail: jest.fn(), canSendUpdateEmails: jest.fn(() => true) }));

const sendMock = jest.mocked(sendUpdateEmail);
type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let admin: User;
let requestNumber = 0;
let subscriber: User;
let notSubscribed: User;
let bannedSubscriber: User;
let pendingSubscriber: User;
let deletedSubscriber: User;

beforeAll(async () => {
  process.env.EMAIL_UPDATES_SEND_INTERVAL_MS = '0';
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/courses', catalogRouter);
  app.use('/api/admin/live-trainings', adminLiveTrainingsRouter);
  app.use('/api/admin/update-announcements', adminAnnouncementsRouter);
  app.use('/api/cron', cronRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  admin = await createUser({ adminRole: 'SUPER_ADMIN', role: 'SuperAdmin' });
});
afterAll(async () => {
  await drainUpdateNotifications();
  if (server) await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  await prisma.$disconnect();
});

beforeEach(async () => {
  sendMock.mockReset();
  sendMock.mockResolvedValue(undefined);
  // Only the people created below may be subscribers in each test.
  await prisma.user.updateMany({ where: { emailUpdatesOptIn: true }, data: { emailUpdatesOptIn: false } });
  const optedIn = { emailUpdatesOptIn: true, emailUpdatesOptInAt: new Date() };
  subscriber = await createUser({ ...optedIn, preferredLocale: 'de' });
  notSubscribed = await createUser();
  bannedSubscriber = await createUser({ ...optedIn, isBanned: true });
  pendingSubscriber = await createUser({ ...optedIn, status: 'PENDING_APPROVAL' });
  deletedSubscriber = await createUser({ ...optedIn, deletionRequestedAt: new Date() });
});

function request(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  const token = jwt.sign({ userId: admin.id, role: admin.role, email: admin.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.8.${++requestNumber % 250}`, Authorization: `Bearer ${token}`, ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response): Promise<any> => response.json();
const sentTo = () => sendMock.mock.calls.map(([message]) => message.to).sort();
const draftCourse = (extra: Record<string, unknown> = {}) =>
  prisma.course.create({
    data: {
      title: 'ახალი კურსი', titleEn: 'Fresh course', description: 'კურსის აღწერა', descriptionEn: 'Course description',
      category: 'Design', lessons: [], originalPrice: 0, status: 'DRAFT', ...extra,
    },
  });
const inSevenDays = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

describe('a course is published for the first time', () => {
  test('e-mails exactly the opted-in, approved, not-banned, not-deleted users — with the unsubscribe headers', async () => {
    const course = await draftCourse();
    const response = await request(`/api/courses/${course.id}`, 'PUT', { status: 'PUBLISHED' });
    expect(response.status).toBe(200);
    await drainUpdateNotifications();

    expect(sentTo()).toEqual([subscriber.email]);
    const message = sendMock.mock.calls[0][0];
    expect(message.subject).toContain('Neuer Kurs'); // the subscriber's language (de), content in English
    expect(message.subject).toContain('Fresh course');
    expect(message.html).toContain(`/courses/${course.id}`);
    expect(message.headers['List-Unsubscribe']).toMatch(/^<https?:\/\/[^>]+\/api\/notifications\/unsubscribe\?token=[^>]+>$/);
    expect(message.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const token = new URL(message.headers['List-Unsubscribe'].slice(1, -1)).searchParams.get('token');
    expect(verifyUnsubscribeToken(token)).toEqual({ ok: true, userId: subscriber.id });

    const rows = await prisma.updateNotificationLog.findMany({ where: { eventKey: buildEventKey('course_published', course.id) } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: subscriber.id, status: 'SENT', eventType: 'course_published' });
    expect(rows[0].sentAt).toBeInstanceOf(Date);
  });

  test('creating a course directly as PUBLISHED announces it too', async () => {
    const response = await request('/api/courses', 'POST', {
      title: 'პირდაპირ გამოქვეყნებული', description: 'ეს არის საკმარისად გრძელი აღწერა კურსისთვის.', category: 'Design',
      lessons: [{ title: 'Lesson one', content: 'Lesson one content text.', durationMinutes: 10 }], originalPrice: 0, status: 'PUBLISHED',
    });
    expect(response.status).toBe(201);
    await drainUpdateNotifications();
    expect(sentTo()).toEqual([subscriber.email]);
  });

  test('re-editing or re-saving the same course never sends a duplicate', async () => {
    const course = await draftCourse();
    await request(`/api/courses/${course.id}`, 'PUT', { status: 'PUBLISHED' });
    await drainUpdateNotifications();
    expect(sendMock).toHaveBeenCalledTimes(1);

    // Re-save, edit, even a direct re-trigger of the same event: the event key already exists.
    await request(`/api/courses/${course.id}`, 'PUT', { status: 'PUBLISHED' });
    await request(`/api/courses/${course.id}`, 'PUT', { title: 'Edited title' });
    notifyCoursePublished(course.id);
    await prisma.course.update({ where: { id: course.id }, data: { status: 'DRAFT' } });
    await prisma.course.update({ where: { id: course.id }, data: { status: 'PUBLISHED' } });
    await request(`/api/courses/${course.id}`, 'PUT', { status: 'PUBLISHED' });
    notifyCoursePublished(course.id);
    await drainUpdateNotifications();

    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(await prisma.updateNotificationLog.count({ where: { eventKey: buildEventKey('course_published', course.id) } })).toBe(1);
  });

  test('a user who subscribes after the announcement does not get the old event, and a restore from ARCHIVED is not "new"', async () => {
    const course = await draftCourse();
    await request(`/api/courses/${course.id}`, 'PUT', { status: 'PUBLISHED' });
    await drainUpdateNotifications();
    const late = await createUser({ emailUpdatesOptIn: true });
    notifyCoursePublished(course.id);
    await drainUpdateNotifications();
    expect(sentTo()).toEqual([subscriber.email]);
    expect(await prisma.updateNotificationLog.count({ where: { userId: late.id } })).toBe(0);

    const archived = await draftCourse({ status: 'ARCHIVED' });
    await request(`/api/courses/${archived.id}`, 'PUT', { status: 'PUBLISHED' });
    await drainUpdateNotifications();
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  test('a course that already has students is not announced as new', async () => {
    const course = await draftCourse();
    await prisma.courseEnrollment.create({ data: { userId: notSubscribed.id, courseId: course.id } });
    await request(`/api/courses/${course.id}`, 'PUT', { status: 'PUBLISHED' });
    await drainUpdateNotifications();
    expect(sendMock).not.toHaveBeenCalled();
  });

  test('the Publish request does not wait for the e-mails', async () => {
    let release!: () => void;
    sendMock.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    const course = await draftCourse();
    const response = await request(`/api/courses/${course.id}`, 'PUT', { status: 'PUBLISHED' });
    expect(response.status).toBe(200); // answered while the provider call is still hanging
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(sendMock).toHaveBeenCalledTimes(1);
    release();
    await drainUpdateNotifications();
  });
});

describe('a live training is published for the first time', () => {
  test('announces on create-as-published, on publish via PUT and on review APPROVE — once per training', async () => {
    const created = await request('/api/admin/live-trainings', 'POST', {
      title: 'Brand workshop', description: 'Hands-on workshop for beginners.', category: 'Design', maxCapacity: 20,
      scheduledAt: inSevenDays().toISOString(), published: true,
    });
    expect(created.status).toBe(201);
    await drainUpdateNotifications();
    expect(sentTo()).toEqual([subscriber.email]);
    expect(sendMock.mock.calls[0][0].subject).toContain('Brand workshop');

    const hidden = await prisma.liveTraining.create({
      data: { title: 'Hidden one', description: 'Not published yet.', category: 'Design', maxCapacity: 10, scheduledAt: inSevenDays(), published: false },
    });
    sendMock.mockClear();
    await request(`/api/admin/live-trainings/${hidden.id}`, 'PUT', { published: true });
    await request(`/api/admin/live-trainings/${hidden.id}`, 'PUT', { published: true, title: 'Hidden one, edited' });
    notifyLiveTrainingPublished(hidden.id);
    await drainUpdateNotifications();
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(await prisma.updateNotificationLog.count({ where: { eventKey: buildEventKey('live_training_published', hidden.id) } })).toBe(1);

    const proposed = await prisma.liveTraining.create({
      data: { title: 'Trainer idea', description: 'Proposed by a trainer.', category: 'Design', maxCapacity: 10, scheduledAt: inSevenDays(), published: false, reviewStatus: 'PENDING_REVIEW' },
    });
    sendMock.mockClear();
    expect((await request(`/api/admin/live-trainings/${proposed.id}/review`, 'POST', { action: 'APPROVE' })).status).toBe(200);
    await drainUpdateNotifications();
    expect(sentTo()).toEqual([subscriber.email]);
  });

  test('a workshop whose date has already passed is not advertised', async () => {
    const past = await prisma.liveTraining.create({
      data: { title: 'Old session', description: 'Already over.', category: 'Design', maxCapacity: 10, scheduledAt: new Date(Date.now() - 86400000), published: false },
    });
    await request(`/api/admin/live-trainings/${past.id}`, 'PUT', { published: true });
    await drainUpdateNotifications();
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe('admin "platform update" announcement', () => {
  const body = { title: `ახალი ფუნქცია ${randomUUID()}`, titleEn: 'A new feature', body: 'ახლა შეგიძლიათ ისწავლოთ უფრო მარტივად.', bodyEn: 'You can now learn more easily.', linkPath: '/courses' };

  test('goes to subscribers once; the identical text cannot be announced twice; a bad link is refused', async () => {
    const first = await request('/api/admin/update-announcements', 'POST', body);
    expect(first.status).toBe(201);
    expect((await json(first)).data.recipients).toBe(1);
    await drainUpdateNotifications();
    expect(sentTo()).toEqual([subscriber.email]);

    expect((await request('/api/admin/update-announcements', 'POST', body)).status).toBe(409);
    await drainUpdateNotifications();
    expect(sendMock).toHaveBeenCalledTimes(1);

    expect((await request('/api/admin/update-announcements', 'POST', { ...body, title: 'Other', linkPath: 'https://evil.example/phish' })).status).toBe(400);
    expect((await request('/api/admin/update-announcements', 'POST', { ...body, title: 'Other', linkPath: '//evil.example' })).status).toBe(400);
    expect((await request('/api/admin/update-announcements', 'POST', { title: 'x' })).status).toBe(400);

    const list = await json(await request('/api/admin/update-announcements'));
    expect(list.data.subscribers).toBe(1);
    expect(list.data.announcements[0].delivery.SENT).toBe(1);
  });

  test('is closed to anyone who is not an admin', async () => {
    const response = await fetch(`${baseUrl}/api/admin/update-announcements`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    expect(response.status).toBe(401);
  });
});

describe('the queue', () => {
  async function queueEvent(count: number) {
    const course = await draftCourse({ status: 'PUBLISHED' });
    await prisma.user.updateMany({ where: { emailUpdatesOptIn: true }, data: { emailUpdatesOptIn: false } });
    for (let i = 0; i < count; i++) await createUser({ emailUpdatesOptIn: true, emailUpdatesOptInAt: new Date() });
    const eventKey = buildEventKey('course_published', course.id);
    expect(await enqueueEvent(eventKey, 'course_published')).toBe(count);
    return eventKey;
  }

  test('two workers draining at once never send the same row twice', async () => {
    const eventKey = await queueEvent(12);
    await Promise.all([processDue(), processDue(), processDue()]);
    expect(sendMock).toHaveBeenCalledTimes(12);
    expect(new Set(sentTo()).size).toBe(12);
    expect(await prisma.updateNotificationLog.count({ where: { eventKey, status: 'SENT' } })).toBe(12);
  });

  test('without a mail provider nothing is claimed: rows stay PENDING with no attempt used, and go out once it is set', async () => {
    const eventKey = await queueEvent(3);
    jest.mocked(canSendUpdateEmails).mockReturnValue(false);
    try {
      for (let i = 0; i < 6; i++) expect(await processDue()).toMatchObject({ sent: 0, failed: 0 });
    } finally {
      jest.mocked(canSendUpdateEmails).mockReturnValue(true);
    }
    expect(sendMock).not.toHaveBeenCalled();
    expect(await prisma.updateNotificationLog.count({ where: { eventKey, status: 'PENDING', attempts: 0 } })).toBe(3);
    expect(await processDue()).toMatchObject({ sent: 3 });
  });

  test('one bad address does not stop the others; the failure is stored and retried later', async () => {
    const eventKey = await queueEvent(4);
    const bad = (await prisma.updateNotificationLog.findFirstOrThrow({ where: { eventKey }, include: { user: true } })).user.email;
    sendMock.mockImplementation(async (message) => { if (message.to === bad) throw new Error('Provider rejected the address'); });
    const first = await processDue();
    expect(first).toMatchObject({ sent: 3, failed: 1 });
    const failed = await prisma.updateNotificationLog.findFirstOrThrow({ where: { eventKey, status: 'FAILED' } });
    expect(failed.errorMessage).toContain('Provider rejected');
    expect(failed.attempts).toBe(1);

    // Not due again immediately...
    expect(await processDue()).toMatchObject({ sent: 0, failed: 0 });
    // ...but the cron sweep picks it up after the retry delay, and this time the provider accepts it.
    await prisma.updateNotificationLog.update({ where: { id: failed.id }, data: { updatedAt: new Date(Date.now() - 20 * 60 * 1000) } });
    sendMock.mockResolvedValue(undefined);
    const sweep = await fetch(`${baseUrl}/api/cron/send-update-notifications`, { method: 'POST', headers: { 'x-cron-secret': process.env.CRON_SECRET! } });
    expect(sweep.status).toBe(200);
    expect((await json(sweep)).due).toBe(1);
    await drainUpdateNotifications();
    expect((await prisma.updateNotificationLog.findUniqueOrThrow({ where: { id: failed.id } })).status).toBe('SENT');

    // The retry is byte-identical to the first attempt (same token, same idempotency key), which is what lets the
    // provider recognise it as the same send instead of rejecting a changed payload under the same key.
    const attempts = sendMock.mock.calls.map(([message]) => message).filter((message) => message.to === bad);
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
  });

  test('a row abandoned in SENDING by a crashed worker is taken over; attempts are capped', async () => {
    const eventKey = await queueEvent(1);
    const row = await prisma.updateNotificationLog.findFirstOrThrow({ where: { eventKey } });
    await prisma.updateNotificationLog.update({ where: { id: row.id }, data: { status: 'SENDING', attempts: 1, updatedAt: new Date(Date.now() - 30 * 60 * 1000) } });
    expect(await processDue()).toMatchObject({ sent: 1 });

    const stuck = await queueEvent(1);
    const stuckRow = await prisma.updateNotificationLog.findFirstOrThrow({ where: { eventKey: stuck } });
    sendMock.mockRejectedValue(new Error('provider down'));
    await prisma.updateNotificationLog.update({ where: { id: stuckRow.id }, data: { status: 'FAILED', attempts: 5, updatedAt: new Date(Date.now() - 60 * 60 * 1000) } });
    sendMock.mockClear();
    expect(await processDue()).toMatchObject({ sent: 0, failed: 0 });
    expect(sendMock).not.toHaveBeenCalled();
  });

  test('opt-in is re-checked right before sending: unsubscribing after queueing means no mail', async () => {
    const eventKey = await queueEvent(2);
    const rows = await prisma.updateNotificationLog.findMany({ where: { eventKey } });
    await prisma.user.update({ where: { id: rows[0].userId }, data: { emailUpdatesOptIn: false } });
    const stats = await processDue();
    expect(stats).toMatchObject({ sent: 1, skipped: 1 });
    const skipped = await prisma.updateNotificationLog.findUniqueOrThrow({ where: { id: rows[0].id } });
    expect(skipped.status).toBe('SKIPPED');
  });

  test('an unpublished course is skipped, not advertised', async () => {
    const eventKey = await queueEvent(1);
    await prisma.course.update({ where: { id: eventKey.split(':')[1] }, data: { status: 'DRAFT' } });
    expect(await processDue()).toMatchObject({ sent: 0, skipped: 1 });
  });
});

describe('the mail itself', () => {
  const content = {
    kind: 'training' as const,
    ka: { title: 'სათაური <b>x</b>', summary: 'მოკლე აღწერა' },
    en: { title: 'Title <b>x</b>', summary: 'Short summary' },
    path: '/live-trainings/abc',
    startsAt: new Date('2026-12-20T10:00:00Z'),
  };

  test.each([...UPDATE_LOCALES])('%s: official footer, unsubscribe link and button, escaped content, one-click headers', (locale) => {
    const userId = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
    const mail = buildUpdateEmail({ userId, userName: 'Ana <script>', locale, kind: 'training', content });
    const copy = UPDATE_COPY[locale];
    for (const part of [ORG_NAME, ORG_DOMAIN, copy.reason, copy.unsubscribeLink, copy.unsubscribeButton, copy.systemNote]) {
      expect(mail.html).toContain(part);
    }
    expect(mail.html).toContain('/unsubscribe?token=');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.text).toContain(copy.unsubscribeLink);
    expect(mail.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const token = new URL(mail.headers['List-Unsubscribe'].slice(1, -1)).searchParams.get('token');
    expect(verifyUnsubscribeToken(token)).toEqual({ ok: true, userId });
  });

  test('Georgian users get the Georgian text, everyone else the English text', () => {
    const base = { userId: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', userName: 'Ana', kind: 'training' as const, content };
    expect(buildUpdateEmail({ ...base, locale: 'ka' }).html).toContain('მოკლე აღწერა');
    expect(buildUpdateEmail({ ...base, locale: 'fr' }).html).toContain('Short summary');
    expect(buildUpdateEmail({ ...base, locale: 'ka' }).html).toContain('გამოწერის გაუქმება');
  });
});
