/** GET /courses/lessons/:id/video-overlays: captions and cards follow the access to the video itself (enrolled, free lesson, locked). */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createCourse, createUser } from '../../test/factories';
import { freeLessonIds } from '../../services/learning/freeLessons';
import voiceRouter from '../courses/lessonVoice';
import { errorHandler } from '../../middleware/errorHandler';

let server: Server;
let baseUrl: string;
let courseId = '';
const lessons: string[] = [];
const captions = [{ start: 0, end: 2, text: 'Hi' }];
beforeAll(async () => {
  const app = express();
  app.use('/courses', voiceRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const l = app.listen(0, '127.0.0.1', () => resolve(l)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  courseId = (await createCourse({})).id;
  await prisma.course.update({ where: { id: courseId }, data: { status: 'PUBLISHED', deliveryMode: 'AI_AGENT_COURSE' } });
  const section = await prisma.courseSection.create({ data: { courseId, title: 'S', order: 0 } });
  const interactive = { en: { mp4Url: 'https://x/en.mp4', seconds: 60, checkpoints: [], renderedAt: 'x', captions, callouts: [] } };
  for (let order = 0; order < 4; order++) lessons.push((await prisma.lesson.create({ data: { sectionId: section.id, title: `L${order}`, order, generatedContent: { interactive } } })).id);
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  await prisma.courseEnrollment.deleteMany({ where: { courseId } });
  await prisma.course.deleteMany({ where: { id: courseId } });
  await prisma.$disconnect();
});

const get = (lessonId: string, u?: { id: string; email: string; role: string }) =>
  fetch(`${baseUrl}/courses/lessons/${lessonId}/video-overlays`, { headers: u ? { Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email, purpose: 'session' }, JWT_SECRET, { expiresIn: '5m' })}` } : {} });

it('needs a session; an unknown lesson is 404', async () => {
  expect((await get(lessons[0])).status).toBe(401);
  expect((await get('none', await createUser({}))).status).toBe(404);
});

it('without access: a free lesson answers, a locked one is refused', async () => {
  const free = await freeLessonIds(courseId);
  expect(free).toContain(lessons[0]);
  expect(free).not.toContain(lessons[3]);
  const learner = await createUser({});
  const open = await get(lessons[0], learner);
  expect(open.status).toBe(200);
  expect(await open.json()).toEqual({ data: { overlays: { 'https://x/en.mp4': { captions, callouts: [] } } } });
  expect((await get(lessons[3], learner)).status).toBe(403);
});

it('an enrolled learner gets every lesson', async () => {
  const learner = await createUser({});
  await prisma.courseEnrollment.create({ data: { userId: learner.id, courseId } });
  expect((await get(lessons[3], learner)).status).toBe(200);
});
