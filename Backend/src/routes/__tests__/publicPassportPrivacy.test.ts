/**
 * Privacy contract for the public leaderboard and the public Digital Passport
 * (regression for the 2026-11-28 finding): user ids were public on the
 * leaderboard, the passport code was derived from the user id, and the
 * anonymous passport endpoint returned certificate codes, per-pillar scores and
 * the grading admin's e-mail while writing to the database.
 * Runs against the real test Postgres (see test/setupEnv.ts).
 */
import 'express-async-errors';
import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import readinessRoutes from '../readinessPassport';
import leaderboardRouter from '../courses/leaderboard';
import { buildPassportCode } from '../../services/digitalPassportService';

// readinessScoringService imports the AI client module; nothing here calls it.
jest.mock('../../services/ai/aiAgentService', () => ({ callTextModel: jest.fn() }));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let student: User;
let admin: User;
let courseId: string;
let secondLessonId: string;
let certificateCode: string;

const FACULTY_BOARD = 'CDC AI & Faculty Board';
const hexOf = (id: string) => id.replace(/-/g, '');

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/courses', leaderboardRouter);
  app.use('/api', readinessRoutes);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.status || 500).json({ message: error.message });
  app.use(errors);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

  student = await createUser({ name: 'Privacy Student', isVerifiedGraduate: true });
  admin = await createUser({ name: 'Faculty Grader', adminRole: 'SUPER_ADMIN', role: 'SuperAdmin' });

  const course = await prisma.course.create({
    data: { title: 'Privacy Course', description: 'fixture', category: 'Engineering', lessons: [], originalPrice: 0, skillsTaught: ['Privacy'] },
  });
  courseId = course.id;
  const section = await prisma.courseSection.create({ data: { courseId, title: 'S1', order: 1 } });
  const lessonOne = await prisma.lesson.create({ data: { sectionId: section.id, title: 'L1', order: 1 } });
  const lessonTwo = await prisma.lesson.create({ data: { sectionId: section.id, title: 'L2', order: 2 } });
  secondLessonId = lessonTwo.id;
  await prisma.courseEnrollment.create({ data: { userId: student.id, courseId } });
  await prisma.lessonProgress.create({ data: { userId: student.id, lessonId: lessonOne.id, completed: true, completedAt: new Date() } });

  // A deliberately STALE stored record: full attendance although only 1 of 2 lessons is done, and the
  // grader recorded the way the old code did (e-mail as lecturerName). A read that re-syncs would rewrite it.
  await prisma.courseReadinessRecord.create({
    data: {
      userId: student.id, courseId, aiMentorScore: 90, attendanceScore: 100, assignmentsScore: 100, lecturerScore: 95, totalScore: 96,
      lecturerName: admin.email, lecturerEvaluatedById: admin.id, lecturerNote: 'PRIVATE-LECTURER-NOTE', aiCritique: 'PRIVATE-AI-CRITIQUE',
    },
  });
  certificateCode = `CERT-${randomUUID()}`;
  await prisma.courseCertificate.create({ data: { userId: student.id, courseId, verificationCode: certificateCode } });
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

function tokenFor(user: User) {
  return jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
}
async function get(path: string, user?: User) {
  const response = await fetch(baseUrl + path, { headers: user ? { Authorization: `Bearer ${tokenFor(user)}` } : {} });
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, body: text ? JSON.parse(text) : null };
}

describe('public course leaderboard', () => {
  test('lists progress without exposing user ids', async () => {
    const response = await get(`/courses/${courseId}/leaderboard`);
    expect(response.status).toBe(200);
    const entries = response.body.data.topStudents;
    expect(entries).toHaveLength(1);
    expect(Object.keys(entries[0]).sort()).toEqual(['avatarUrl', 'completedLessons', 'completionPercent', 'name', 'rank', 'xp']);
    expect(entries[0].name).toBe('Privacy Student');
    expect(response.text).not.toContain(student.id);
    expect(response.text.toLowerCase()).not.toContain(hexOf(student.id));
  });
});

describe('public digital passport', () => {
  test.each([
    ['upper-case user-id-derived code', () => `CDC-PASS-${hexOf(student.id).toUpperCase()}`],
    ['lower-case user-id-derived code', () => `CDC-PASS-${hexOf(student.id)}`],
    ['legacy 10-hex short code', () => `CDC-PASS-${hexOf(student.id).slice(0, 10)}`],
    ['garbage', () => 'CDC-PASS-nope'],
  ])('%s no longer returns any data', async (_label, code) => {
    const response = await get(`/passport/public/${code()}`);
    expect(response.status).toBe(404);
    expect(response.text).not.toContain('Privacy Student');
  });

  test('the opaque code returns only the small public view, with no e-mail or internal id', async () => {
    const response = await get(`/passport/public/${buildPassportCode(student.id)}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = response.body;
    expect(Object.keys(body).sort()).toEqual(['certificates', 'courseHistory', 'passportCode', 'skills', 'stats', 'student']);
    expect(body.student).toEqual({ name: 'Privacy Student', isVerifiedGraduate: true });
    // Stored record says 96 (stale: attendance 100, AI pillar not re-evaluated). The public view shows the LIVE
    // read-only score: attendance 1/2 lessons = 50, AI evidence changed = 0, assignments 100, lecturer 95 -> 61.
    expect(body.courseHistory).toEqual([expect.objectContaining({ courseTitle: 'Privacy Course', totalScore: 61, passedThreshold: false })]);
    expect(body.stats.averageReadiness).toBe(61);
    expect(Object.keys(body.courseHistory[0]).sort()).toEqual(['category', 'courseId', 'courseTitle', 'courseTitleEn', 'evaluatedAt', 'passedThreshold', 'totalScore']);
    expect(body.certificates).toEqual([expect.objectContaining({ code: certificateCode, courseTitle: 'Privacy Course' })]);
    expect(body.skills).toEqual(['Privacy']);

    const leaked = [admin.email, student.email, student.id, admin.id, hexOf(student.id), 'PRIVATE-LECTURER-NOTE', 'PRIVATE-AI-CRITIQUE',
      'lecturer', 'mentorOrLecturer', 'breakdown', 'aiMentor', 'attendance', 'assignments'];
    for (const value of leaked) expect(response.text.toLowerCase()).not.toContain(value.toLowerCase());
    expect(response.text).not.toContain('@');
  });

  test('anonymous reads never write to the database', async () => {
    const before = await prisma.courseReadinessRecord.findUniqueOrThrow({ where: { userId_courseId: { userId: student.id, courseId } } });
    await get(`/passport/public/${buildPassportCode(student.id)}`);
    await get(`/passport/public/${buildPassportCode(student.id)}`);
    const after = await prisma.courseReadinessRecord.findUniqueOrThrow({ where: { userId_courseId: { userId: student.id, courseId } } });
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(after.attendanceScore).toBe(100); // a re-sync would have recomputed this to 50 (1 of 2 lessons)
    expect(after.totalScore).toBe(96);
    expect(await prisma.courseReadinessRecord.count({ where: { userId: student.id } })).toBe(1);
  });

  test('the public score follows live progress without the student logging in or any write', async () => {
    const progress = await prisma.lessonProgress.create({ data: { userId: student.id, lessonId: secondLessonId, completed: true, completedAt: new Date() } });
    try {
      const response = await get(`/passport/public/${buildPassportCode(student.id)}`);
      expect(response.body.courseHistory[0].totalScore).toBe(73); // attendance now 2/2 -> (0 + 100 + 100 + 95) / 4
      const stored = await prisma.courseReadinessRecord.findUniqueOrThrow({ where: { userId_courseId: { userId: student.id, courseId } } });
      expect(stored.totalScore).toBe(96);
    } finally {
      await prisma.lessonProgress.delete({ where: { id: progress.id } });
    }
  });

  test('banned accounts have no public passport', async () => {
    const banned = await createUser({ name: 'Banned Student', isBanned: true });
    expect((await get(`/passport/public/${buildPassportCode(banned.id)}`)).status).toBe(404);
  });
});

describe('student-facing passport and readiness', () => {
  test('/passport/me gives the student their opaque link and hides the grader e-mail', async () => {
    const response = await get('/passport/me', student);
    expect(response.status).toBe(200);
    expect(response.body.passportCode).toBe(buildPassportCode(student.id));
    expect(response.body.passportCode.toLowerCase()).not.toContain(hexOf(student.id).slice(0, 12));
    expect(response.body.courseHistory[0].mentorOrLecturer).toBe(FACULTY_BOARD);
    expect(response.text).not.toContain(admin.email);
    expect(response.text).not.toContain(admin.id);
    // Sanity for the no-write test above: the owner's own view DOES re-sync, so that test can tell the two apart.
    const refreshed = await prisma.courseReadinessRecord.findUniqueOrThrow({ where: { userId_courseId: { userId: student.id, courseId } } });
    expect(refreshed.attendanceScore).toBe(50);
  });

  test('/readiness/:courseId does not hand the student the grader e-mail or user id', async () => {
    const response = await get(`/readiness/${courseId}`, student);
    expect(response.status).toBe(200);
    expect(response.body.record.lecturerName).toBe(FACULTY_BOARD);
    expect(response.body.record).not.toHaveProperty('lecturerEvaluatedById');
    expect(response.text).not.toContain(admin.email);
    expect(response.text).not.toContain(admin.id);
  });

  test('a new faculty grade stores the grader display name, not their e-mail', async () => {
    const response = await fetch(`${baseUrl}/readiness/${courseId}/lecturer-grade`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(admin)}` },
      body: JSON.stringify({ studentId: student.id, lecturerScore: 92 }),
    });
    expect(response.status).toBe(200);
    const stored = await prisma.courseReadinessRecord.findUniqueOrThrow({ where: { userId_courseId: { userId: student.id, courseId } } });
    expect(stored.lecturerName).toBe('Faculty Grader');
    expect(stored.lecturerName).not.toContain('@');
    expect(stored.lecturerScore).toBe(92);
  });

  test('/readiness/my/summary also hides the grader', async () => {
    const response = await get('/readiness/my/summary', student);
    expect(response.status).toBe(200);
    expect(response.body.records.length).toBeGreaterThan(0);
    expect(response.text).not.toContain(admin.email);
    expect(response.text).not.toContain(admin.id);
    expect(response.body.records[0].record).not.toHaveProperty('lecturerEvaluatedById');
  });
});

describe('own passport QR', () => {
  const own = () => `https://cdc.test/passport/${buildPassportCode(student.id)}`;

  test('draws the own passport link as SVG on our API (no third-party QR service)', async () => {
    const response = await get(`/passport/me/qr?url=${encodeURIComponent(own())}`, student);
    expect(response.status).toBe(200);
    expect(response.body.svg).toMatch(/^<\?xml|^<svg/);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  test.each([
    ['the link of another user', () => `https://cdc.test/passport/${buildPassportCode(admin.id)}`],
    ['an arbitrary URL', () => 'https://evil.test/anything'],
    ['a non-URL', () => 'nope'],
  ])('refuses %s', async (_label, url) => {
    expect((await get(`/passport/me/qr?url=${encodeURIComponent(url())}`, student)).status).toBe(400);
  });

  test('requires login', async () => {
    expect((await get(`/passport/me/qr?url=${encodeURIComponent(own())}`)).status).toBe(401);
  });
});

describe('public passport rate limit', () => {
  test('bulk probing is throttled with 429 + Retry-After', async () => {
    const code = `CDC-PASS-${'0'.repeat(32)}`;
    const statuses: number[] = [];
    let retryAfter: string | null = null;
    for (let i = 0; i < 40; i++) {
      const response = await get(`/passport/public/${code}`);
      statuses.push(response.status);
      if (response.status === 429) retryAfter ??= response.headers.get('retry-after');
    }
    expect(statuses).toContain(429);
    expect(statuses[0]).toBe(404);
    expect(Number(retryAfter)).toBeGreaterThan(0);
  });
});
