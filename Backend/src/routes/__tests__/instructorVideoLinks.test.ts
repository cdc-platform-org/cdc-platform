// The other places a mentor can put a link: course intro video and lesson resources must not embed a video from
// the platform's shared library unless it is the mentor's own. Other sites stay allowed.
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
const THEIRS = randomUUID();
const MINE = randomUUID();
const embed = (id: string) => `https://player.mediadelivery.net/embed/1/${id}`;

async function courseOf(owner: User, lesson: { bunnyVideoId?: string; resources?: string[] } = {}, introVideoUrl?: string) {
  const course = await createCourse({ instructorId: owner.id });
  courses.push(course.id);
  await prisma.course.update({ where: { id: course.id }, data: { status: 'DRAFT', introVideoUrl } });
  const section = await prisma.courseSection.create({ data: { courseId: course.id, title: 'Section', order: 0 } });
  const row = await prisma.lesson.create({ data: { sectionId: section.id, title: 'Lesson', order: 0, ...lesson } });
  return { courseId: course.id, sectionId: section.id, lessonId: row.id };
}
const send = (method: string, path: string, body: unknown) =>
  fetch(`${base}/api/instructor/courses${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: mentor.id, role: mentor.role, email: mentor.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}` },
    body: JSON.stringify(body),
  });

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/instructor/courses', instructorRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mentor = await createUser({ role: 'Mentor' });
  other = await createUser({ role: 'Mentor' });
  await courseOf(other, { bunnyVideoId: THEIRS });
  await courseOf(mentor, { bunnyVideoId: MINE });
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.course.deleteMany({ where: { OR: [{ id: { in: courses } }, { instructorId: { in: [mentor.id, other.id] } }] } });
  await prisma.user.deleteMany({ where: { id: { in: [mentor.id, other.id] } } });
  await prisma.$disconnect();
});

const FOREIGN = [
  embed(THEIRS),
  `//iframe.mediadelivery.net/play/1/${THEIRS}`,
  `https://player%2Emediadelivery%2Enet/embed/1/${THEIRS}`,
  'https://player.mediadelivery.net/embed/1/not-an-id',
  // The browser drops the tab, newline and CR: the id is theirs although the text shows only mine whole.
  `https://player.mediadelivery.net/embed/1/${THEIRS.slice(0, 11)}\t${THEIRS.slice(11)}#${MINE}`,
  `https://player.mediadelivery.net/embed/1/${THEIRS.slice(0, 20)}\r\n${THEIRS.slice(20)}#${MINE}`,
  `https://player.media\tdelivery.net/embed/1/${THEIRS}`,
  // One escaped character hides their id; the broken escape at the end stops the whole link from being decoded.
  `https://player.mediadelivery.net/embed/1/${THEIRS.slice(0, 11)}%${THEIRS.charCodeAt(11).toString(16)}${THEIRS.slice(12)}?v=${MINE}#%`,
];

it.each(FOREIGN)('refuses %s as intro video and as a lesson link', async (link) => {
  const { courseId, sectionId, lessonId } = await courseOf(mentor);
  expect((await send('PUT', `/${courseId}`, { introVideoUrl: link })).status).toBe(403);
  expect((await send('PUT', `/lessons/${lessonId}`, { resources: ['https://example.com/a.pdf', link] })).status).toBe(403);
  expect((await send('POST', `/sections/${sectionId}/lessons`, { title: 'New', order: 1, resources: [link] })).status).toBe(403);
  expect((await prisma.course.findUniqueOrThrow({ where: { id: courseId } })).introVideoUrl).toBeNull();
  expect((await prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } })).resources).toEqual([]);
  expect(await prisma.lesson.count({ where: { sectionId } })).toBe(1);
});

it("allows the mentor's own video and other sites", async () => {
  const { courseId, lessonId } = await courseOf(mentor);
  expect((await send('PUT', `/${courseId}`, { introVideoUrl: embed(MINE) })).status).toBe(200);
  expect((await send('PUT', `/${courseId}`, { introVideoUrl: 'https://www.youtube.com/watch?v=abcdefghijk' })).status).toBe(200);
  expect((await send('PUT', `/lessons/${lessonId}`, { resources: [embed(MINE), 'https://example.com/a.pdf'] })).status).toBe(200);
});

it.each(['javascript:alert(1)', ' JAVA\tSCRIPT:alert(1)', 'data:text/html,<script>1</script>'])('refuses the link %j', async (link) => {
  const { courseId, lessonId } = await courseOf(mentor);
  expect((await send('PUT', `/${courseId}`, { introVideoUrl: link })).status).toBe(400);
  expect((await send('PUT', `/lessons/${lessonId}`, { resources: [link] })).status).toBe(400);
});

it('keeps a link that was already there (set by an admin) while other fields are edited', async () => {
  const { courseId, lessonId } = await courseOf(mentor, { resources: [embed(THEIRS)] }, embed(THEIRS));
  expect((await send('PUT', `/${courseId}`, { introVideoUrl: embed(THEIRS), title: 'Renamed course' })).status).toBe(200);
  expect((await send('PUT', `/lessons/${lessonId}`, { resources: [embed(THEIRS)], title: 'Renamed' })).status).toBe(200);
});
