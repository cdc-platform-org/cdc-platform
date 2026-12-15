// The digital-passport part of the public certificate check (GET /api/courses/verify/:code): modules, included tools,
// verified skills and how it was assessed - and what it must NOT reveal (the exam score). Real database, like certificateA4.test.ts.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import { prisma } from '../../lib/prisma';
import { createUser, createCourse } from '../../test/factories';
import courseRoutes from '../courses';
import { errorHandler } from '../../middleware/errorHandler';
import * as passportService from '../../services/learning/certificatePassport';
import { loadCertificatePassport } from '../../services/learning/certificatePassport';

jest.setTimeout(60_000);

describe('certificate passport (modules, tools, verified skills, assessment)', () => {
  let server: Server;
  let base: string;
  const users: string[] = [];
  beforeAll(async () => {
    const app = express(); app.use(express.json());
    app.use('/api/courses', courseRoutes); app.use(errorHandler);
    server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.courseCertificate.deleteMany({ where: { userId: { in: users } } });
    await prisma.examAttempt.deleteMany({ where: { userId: { in: users } } });
    await prisma.verifiedSkill.deleteMany({ where: { userId: { in: users } } });
    await prisma.$disconnect();
  });

  async function issued(opts: { exam?: boolean; verify?: string[] } = {}) {
    const user = await createUser(); users.push(user.id);
    const course = await createCourse({});
    await prisma.course.update({ where: { id: course.id }, data: { skillsTaught: ['Emails', 'Pitching', 'Negotiation'], aiToolKeys: ['design-studio', 'not-a-real-tool', 'code-studio'] } });
    const s1 = await prisma.courseSection.create({ data: { courseId: course.id, title: 'მოდული 1', titleEn: 'Module 1', order: 1 } });
    await prisma.courseSection.create({ data: { courseId: course.id, title: 'მოდული 2', order: 2 } });
    await prisma.lesson.createMany({ data: [{ sectionId: s1.id, title: 'L1', durationSeconds: 1800, order: 1 }] });
    await prisma.courseEnrollment.create({ data: { userId: user.id, courseId: course.id } });
    if (opts.exam) {
      const exam = await prisma.exam.create({ data: { courseId: course.id, passingScore: 70 } });
      await prisma.examAttempt.create({ data: { userId: user.id, examId: exam.id, score: 93.7, passed: true, questions: [] } });
    }
    for (const skillName of opts.verify ?? []) await prisma.verifiedSkill.create({ data: { userId: user.id, skillName, verifiedVia: 'COURSE_COMPLETION', courseId: course.id } });
    const code = `CDC-CERT-20261206-${randomUUID().slice(0, 10).toUpperCase()}`;
    await prisma.courseCertificate.create({ data: { userId: user.id, courseId: course.id, verificationCode: code } });
    return { user, course, code };
  }

  it('lists the modules, the included tools (known keys only) and the verified skills after a passed exam', async () => {
    const { user, course } = await issued({ exam: true, verify: ['Emails', 'Pitching'] });
    const passport = await loadCertificatePassport(course.id, user.id);
    expect(passport.modules).toEqual([{ title: 'მოდული 1', titleEn: 'Module 1' }, { title: 'მოდული 2', titleEn: null }]);
    expect(passport.tools).toEqual([{ key: 'design-studio', label: 'Design Studio' }, { key: 'code-studio', label: 'Code & SQL Studio' }]);
    // Only skills the holder really has a verified record for; "Negotiation" was taught but is not claimed.
    expect(passport).toMatchObject({ skills: ['Emails', 'Pitching'], skillsBasis: 'VERIFIED_RECORD', lessonCount: 1 });
    expect(passport.assessment).toMatchObject({ kind: 'EXAM', passingScore: 70 });
  });

  it('falls back to the course programme list, labelled as such, when the holder has no verified-skill records', async () => {
    const { user, course } = await issued();
    const passport = await loadCertificatePassport(course.id, user.id);
    expect(passport).toMatchObject({ skills: ['Emails', 'Pitching', 'Negotiation'], skillsBasis: 'COURSE_PROGRAM', assessment: { kind: 'COURSE_COMPLETION' } });
  });

  it('serves it on the public check without the exam score, and 404s an unknown code', async () => {
    const { code } = await issued({ exam: true, verify: ['Emails'] });
    const res = await fetch(`${base}/api/courses/verify/${code}`);
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { verificationCode: string; passport: { modules: unknown[]; skillsBasis: string } } };
    expect(data.verificationCode).toBe(code);
    expect(data.passport.modules).toHaveLength(2);
    expect(data.passport.skillsBasis).toBe('VERIFIED_RECORD');
    expect(JSON.stringify(data)).not.toContain('93.7'); // the exam score is never public
    expect(JSON.stringify(data.passport).toLowerCase()).not.toContain('"score"');
    expect((await fetch(`${base}/api/courses/verify/CDC-CERT-00000000-NOTREAL000`)).status).toBe(404);
  });
  it('shows the pass mark only while the passed score still reaches it (an admin raising the mark later must not print a mark the holder never met)', async () => {
    const { user, course } = await issued({ exam: true });
    await prisma.exam.updateMany({ where: { courseId: course.id }, data: { passingScore: 95 } }); // the holder passed with 93.7 when the mark was 70
    expect((await loadCertificatePassport(course.id, user.id)).assessment).toEqual(expect.objectContaining({ kind: 'EXAM', passingScore: null }));
    await prisma.exam.updateMany({ where: { courseId: course.id }, data: { passingScore: 90 } });
    expect((await loadCertificatePassport(course.id, user.id)).assessment).toEqual(expect.objectContaining({ kind: 'EXAM', passingScore: 90 }));
  });

  it('a failing passport loader never breaks the basic "this certificate is real" answer: 200 with passport null', async () => {
    const { code } = await issued({ exam: true });
    const spy = jest.spyOn(passportService, 'loadCertificatePassport').mockRejectedValueOnce(new Error('db hiccup'));
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const res = await fetch(`${base}/api/courses/verify/${code}`);
      expect(res.status).toBe(200);
      const { data } = (await res.json()) as { data: { verificationCode: string; passport: unknown } };
      expect(data.verificationCode).toBe(code);
      expect(data.passport).toBeNull();
    } finally {
      spy.mockRestore();
      quiet.mockRestore();
    }
  });
});
