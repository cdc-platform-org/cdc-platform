// A mentor may point their lesson only at a video that is already theirs: another course's id (visible in any
// player's address) must not be attachable, whether pasted as an id or as an embed URL.
import 'express-async-errors';
import { randomUUID } from 'crypto';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createCourse, createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import instructorRoutes from '../instructorCourses';

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base = '';
let mentor: User;
let other: User;
const courses: string[] = [];

// Real Bunny ids are GUIDs; that is what gets picked out of a pasted URL.
const run = `${Date.now()}`;
const THEIRS = randomUUID();
const MINE = randomUUID();
const MINE_EN = randomUUID();

async function lessonOf(owner: User, data: { bunnyVideoId?: string; generatedContent?: object } = {}) {
  const course = await createCourse({ instructorId: owner.id });
  courses.push(course.id);
  // Mentors may edit drafts only.
  await prisma.course.update({ where: { id: course.id }, data: { status: 'DRAFT' } });
  const section = await prisma.courseSection.create({ data: { courseId: course.id, title: 'Section', order: 0 } });
  return prisma.lesson.create({ data: { sectionId: section.id, title: 'Lesson', order: 0, ...data } });
}

const put = (lessonId: string, body: unknown) =>
  fetch(`${base}/api/instructor/courses/lessons/${lessonId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: mentor.id, role: mentor.role, email: mentor.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}` },
    body: JSON.stringify(body),
  });
const videoOf = async (id: string) => (await prisma.lesson.findUniqueOrThrow({ where: { id } })).bunnyVideoId;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/instructor/courses', instructorRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mentor = await createUser({ role: 'Mentor' });
  other = await createUser({ role: 'Mentor' });
  await lessonOf(other, { bunnyVideoId: THEIRS });
  await lessonOf(mentor, { bunnyVideoId: MINE, generatedContent: { en: { videoId: MINE_EN } } });
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.user.deleteMany({ where: { id: { in: [mentor.id, other.id] } } });
  await prisma.$disconnect();
});

it.each([
  ['an id', THEIRS],
  ['an embed URL', `https://player.mediadelivery.net/embed/1/${THEIRS}?autoplay=true`],
  ['an unknown id', `nobody-${run}`],
])("refuses another course's video given as %s", async (_name, bunnyVideoId) => {
  const lesson = await lessonOf(mentor);
  const res = await put(lesson.id, { bunnyVideoId, title: 'Renamed' });
  expect(res.status).toBe(403);
  const saved = await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
  expect(saved).toMatchObject({ bunnyVideoId: null, title: 'Lesson' });
});

it("reuses the mentor's own video, also as a URL or a second-language one", async () => {
  const lesson = await lessonOf(mentor);
  expect((await put(lesson.id, { bunnyVideoId: `https://player.mediadelivery.net/embed/1/${MINE}` })).status).toBe(200);
  expect(await videoOf(lesson.id)).toBe(MINE);
  const second = await lessonOf(mentor);
  expect((await put(second.id, { bunnyVideoId: MINE_EN })).status).toBe(200);
});

it('still saves a lesson whose video is unchanged, and lets the mentor clear it', async () => {
  const lesson = await lessonOf(mentor, { bunnyVideoId: `set-by-admin-${run}` });
  expect((await put(lesson.id, { bunnyVideoId: `set-by-admin-${run}`, title: 'Renamed' })).status).toBe(200);
  expect((await put(lesson.id, { bunnyVideoId: '' })).status).toBe(200);
  expect(await videoOf(lesson.id)).toBeNull();
});

it("refuses a video that is also in someone else's course", async () => {
  await lessonOf(mentor, { bunnyVideoId: THEIRS }); // attached before this rule existed
  const lesson = await lessonOf(mentor);
  expect((await put(lesson.id, { bunnyVideoId: THEIRS })).status).toBe(403);
});
