// With the token key set, pages get signed player links; and nobody but an admin can get another course's video
// signed by typing its link into their own live training or product.
process.env.BUNNY_STREAM_LIBRARY_ID = '4242';
process.env.BUNNY_STREAM_TOKEN_KEY = 'test-token-key';

import 'express-async-errors';
import { randomUUID } from 'crypto';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { prisma } from '../../lib/prisma';
import { createCourse, createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import { isForeignEmbed } from '../../services/learning/mentorVideoLinks';
import catalogRoutes from '../courses/catalog';

let server: Server;
let base = '';
let courseId = '';
let ownerId = '';
let strangerId = '';
const VIDEO = randomUUID();
const link = `https://player.mediadelivery.net/embed/4242/${VIDEO}`;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/courses', catalogRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ownerId = (await createUser({ role: 'Mentor' })).id;
  strangerId = (await createUser({ role: 'Mentor' })).id;
  courseId = (await createCourse({ instructorId: ownerId })).id;
  await prisma.course.update({ where: { id: courseId }, data: { introVideoUrl: link } });
  const section = await prisma.courseSection.create({ data: { courseId, title: 'Section', order: 0 } });
  await prisma.lesson.create({ data: { sectionId: section.id, title: 'Free', order: 0, bunnyVideoId: VIDEO, isFreePreview: true } });
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.course.deleteMany({ where: { id: courseId } });
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, strangerId] } } });
  await prisma.$disconnect();
});

it('signs the intro video and the free preview, without changing what is stored', async () => {
  const course = (await (await fetch(`${base}/api/courses/${courseId}`)).json()) as { data: { introVideoUrl: string } };
  expect(course.data.introVideoUrl).toContain(`${VIDEO}?token=`);
  const syllabus = (await (await fetch(`${base}/api/courses/${courseId}/syllabus`)).json()) as { data: { lessons: { embedUrl: string; videos: Record<string, string> }[] }[] };
  const lesson = syllabus.data[0].lessons[0];
  expect(lesson.embedUrl).toContain('token=');
  expect(Object.values(lesson.videos)).toContain(lesson.embedUrl);
  expect((await prisma.course.findUniqueOrThrow({ where: { id: courseId } })).introVideoUrl).toBe(link);
});

it("tells another course's video apart from one's own and from other sites", async () => {
  expect(await isForeignEmbed(link, strangerId)).toBe(true);
  expect(await isForeignEmbed(`https://iframe.media\tdelivery.net/play/4242/${VIDEO}`, strangerId)).toBe(true);
  expect(await isForeignEmbed(link, ownerId)).toBe(false);
  expect(await isForeignEmbed('https://youtu.be/abcdefghijk', strangerId)).toBe(false);
  expect(await isForeignEmbed(null, strangerId)).toBe(false);
});
