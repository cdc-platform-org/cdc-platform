/**
 * QA block 3: an exam session token must be spendable ONCE. POST /exam/submit used to verify only the token's signature
 * and expiry, so after a FAILED attempt (whose response reveals every correct answer in `review`) the same token could be
 * submitted again with those answers and pass — bypassing the retake cooldown and the fresh-questions rule that
 * /exam/start enforces.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser, createCourse } from '../../test/factories';
import examRouter from '../courses/examAndCertificates';
import { errorHandler } from '../../middleware/errorHandler';
import { createExamSessionToken } from '../../services/exams/examSessionService';
import type { GeneratedQuestion } from '../../services/exams/aiExamService';

jest.mock('../../services/readinessScoringService', () => ({
  getOrSyncCourseReadiness: jest.fn().mockResolvedValue({ eligibleForExam: true }),
  toStudentReadinessView: jest.fn(),
}));

const questions: GeneratedQuestion[] = [1, 2].map((n) => ({
  id: `q${n}`, topic: `topic ${n}`, question: `Question ${n}?`, options: { A: 'a', B: 'b', C: 'c', D: 'd' }, correctAnswer: 'A', explanation: 'because',
}));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/courses', examRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const l = app.listen(0, '127.0.0.1', () => resolve(l)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
});

async function setup() {
  const student = await createUser({});
  const course = await createCourse({});
  const section = await prisma.courseSection.create({ data: { courseId: course.id, title: 's', order: 1 } });
  const lesson = await prisma.lesson.create({ data: { sectionId: section.id, title: 'l', order: 1 } });
  await prisma.lessonProgress.create({ data: { userId: student.id, lessonId: lesson.id, completed: true, completedAt: new Date() } });
  await prisma.courseEnrollment.create({ data: { userId: student.id, courseId: course.id, commissionRate: 0, commissionAmount: 0, netAmount: 0 } });
  const exam = await prisma.exam.create({ data: { courseId: course.id, passingScore: 100, cooldownHours: 24, questionCount: 2 } });
  return { student, course, exam };
}

const submit = (student: { id: string; email: string; role: string }, courseId: string, sessionToken: string, answer: 'A' | 'B') =>
  fetch(`${baseUrl}/courses/${courseId}/exam/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: student.id, role: student.role, email: student.email, purpose: 'session' }, JWT_SECRET, { expiresIn: '5m' })}` },
    body: JSON.stringify({ sessionToken, answers: { q1: answer, q2: answer } }),
  });

describe('POST /courses/:id/exam/submit', () => {
  it('scores a failed attempt, then refuses to score the SAME session again', async () => {
    const { student, course, exam } = await setup();
    const token = createExamSessionToken({ userId: student.id, courseId: course.id, examId: exam.id, questions, durationMinutes: 10 });

    const first = await submit(student, course.id, token, 'B');
    expect(first.status).toBe(200);
    const body = (await first.json()) as { data: { passed: boolean; review: { correctAnswer: string }[] } };
    expect(body.data.passed).toBe(false);
    expect(body.data.review[0].correctAnswer).toBe('A'); // the answers are revealed after a fail …

    const replay = await submit(student, course.id, token, 'A'); // … so the replay with the right ones must be refused
    expect(replay.status).toBe(409);
    expect(await prisma.examAttempt.count({ where: { userId: student.id, examId: exam.id } })).toBe(1);
    expect(await prisma.examAttempt.count({ where: { userId: student.id, examId: exam.id, passed: true } })).toBe(0);
  });

  it('two simultaneous submits of one session create exactly one attempt', async () => {
    const { student, course, exam } = await setup();
    const token = createExamSessionToken({ userId: student.id, courseId: course.id, examId: exam.id, questions, durationMinutes: 10 });
    const results = await Promise.all([submit(student, course.id, token, 'B'), submit(student, course.id, token, 'B')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.examAttempt.count({ where: { userId: student.id, examId: exam.id } })).toBe(1);
  });

  it('a session started AFTER an earlier attempt is still scored (the retake flow keeps working)', async () => {
    const { student, course, exam } = await setup();
    await prisma.examAttempt.create({
      data: { userId: student.id, examId: exam.id, score: 0, passed: false, questions: [], weakTopics: [], completedAt: new Date(Date.now() - 25 * 3600 * 1000) },
    });
    const token = createExamSessionToken({ userId: student.id, courseId: course.id, examId: exam.id, questions, durationMinutes: 10 });
    expect((await submit(student, course.id, token, 'B')).status).toBe(200);
  });
});
