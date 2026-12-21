// The mentor CV link and experience summary travel from the admin course editor to the public course API, can be
// cleared again, and only a course manager can write them. Runs against the real test Postgres (test/setupEnv.ts).
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createCourse, createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import catalogRoutes from '../courses/catalog';

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base = '';
let admin: User;
let student: User;
let courseId = '';
const CV = 'https://www.linkedin.com/in/mentor';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/courses', catalogRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/courses`;
  admin = await createUser({ adminRole: 'MANAGER' });
  student = await createUser();
  courseId = (await createCourse({})).id;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.course.deleteMany({ where: { id: courseId } });
  await prisma.user.deleteMany({ where: { id: { in: [admin.id, student.id] } } });
  await prisma.$disconnect();
});

function save(body: unknown, user?: User) {
  const token = user && jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${base}/${courseId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}
type PublicCourse = { id: string; mentorCvUrl: string | null; mentorExperience: string | null; mentorExperienceEn: string | null };
const publicCourse = async () => ((await (await fetch(`${base}/${courseId}`)).json()) as { data: PublicCourse }).data;

it('a course without a mentor CV answers with nulls', async () => {
  expect(await publicCourse()).toMatchObject({ mentorCvUrl: null, mentorExperience: null, mentorExperienceEn: null });
});

it('refuses visitors and students', async () => {
  expect((await save({ mentorCvUrl: CV })).status).toBe(401);
  expect((await save({ mentorCvUrl: CV }, student)).status).toBe(403);
  expect((await publicCourse()).mentorCvUrl).toBeNull();
});

it('stores the CV, shows it in the public detail and list, and keeps it when another field is edited', async () => {
  const cv = { mentorCvUrl: CV, mentorExperience: '**10 წელი** დიზაინში', mentorExperienceEn: '**10 years** in design' };
  expect((await save(cv, admin)).status).toBe(200);
  expect((await save({ mentorTitle: 'Art Director' }, admin)).status).toBe(200);
  expect(await publicCourse()).toMatchObject(cv);
  const list = (await (await fetch(base)).json()) as { data: PublicCourse[] };
  expect(list.data.find((c) => c.id === courseId)).toMatchObject(cv);
});

it('refuses a script link and keeps the stored one', async () => {
  expect((await save({ mentorCvUrl: 'javascript:alert(1)' }, admin)).status).toBe(400);
  expect((await publicCourse()).mentorCvUrl).toBe(CV);
});

it('clears the fields when the admin empties them', async () => {
  expect((await save({ mentorCvUrl: '', mentorExperience: '', mentorExperienceEn: '' }, admin)).status).toBe(200);
  expect(await publicCourse()).toMatchObject({ mentorCvUrl: null, mentorExperience: null, mentorExperienceEn: null });
});
