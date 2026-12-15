// Freemium of catalog courses: lessons 1-2 (course order) open for a signed-in learner without enrollment, lesson 3+ is a locked shell
// (no video, notes, resources, assignment) until the learner has access; drafts never open; FREE_LESSONS_PER_COURSE=0 switches it off.
// Real routes and database; no network.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createCourse, createUser } from '../../test/factories';
import courseRoutes from '../courses';
import { errorHandler } from '../../middleware/errorHandler';

type User = Awaited<ReturnType<typeof createUser>>;
const users: string[] = [];
const courses: string[] = [];
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/courses', courseRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.lessonProgress.deleteMany({ where: { userId: { in: users } } });
  await prisma.courseEnrollment.deleteMany({ where: { userId: { in: users } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});
afterEach(() => { delete process.env.FREE_LESSONS_PER_COURSE; });

async function person(): Promise<User> {
  const u = await createUser({ role: 'Student' });
  users.push(u.id);
  return u;
}
const get = (u: User | null, path: string) => fetch(`${base}/api/courses${path}`, { headers: u ? { Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}` } : {} });
const post = (u: User, path: string, body: unknown) => fetch(`${base}/api/courses${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}` }, body: JSON.stringify(body) });

/** The freemium belongs to ready-made AI courses only. */
async function aiCourse() {
  const c = await createCourse({});
  return prisma.course.update({ where: { id: c.id }, data: { deliveryMode: 'AI_AGENT_COURSE' } });
}

/** Two sections (2 + 2 lessons): the free lessons are the first 2 of the COURSE, not of each section. */
async function course(status: 'PUBLISHED' | 'DRAFT' = 'PUBLISHED') {
  const c = await aiCourse();
  courses.push(c.id);
  if (status !== 'PUBLISHED') await prisma.course.update({ where: { id: c.id }, data: { status } });
  const ids: string[] = [];
  for (const [s, title] of ['One', 'Two'].entries()) {
    const section = await prisma.courseSection.create({ data: { courseId: c.id, title, order: s } });
    for (let i = 0; i < 2; i++) {
      const l = await prisma.lesson.create({ data: { sectionId: section.id, title: `${title} ${i + 1}`, order: i, bunnyVideoId: `video-${s}-${i}`, resources: ['https://example.test/r.pdf'], assignmentPrompt: 'secret task', conspectusEn: 'secret notes' } });
      ids.push(l.id);
    }
  }
  return { id: c.id, ids };
}
const lessonsOf = async (res: Response) => ((await res.json()) as any).data.flatMap((s: any) => s.lessons) as any[];

describe('free lessons', () => {
  it('only ready-made AI courses are free to try: an instructor-led course gives nothing away', async () => {
    const me = await person();
    const live = await course();
    await prisma.course.update({ where: { id: live.id }, data: { deliveryMode: 'LIVE_WORKSHOP' } });
    expect((await get(me, `/${live.id}/curriculum`)).status).toBe(403);
    expect((await get(me, `/lessons/${live.ids[0]}/self-check`)).status).toBe(403);
    expect((await post(me, `/lessons/${live.ids[0]}/progress`, { completed: true })).status).toBe(403);
  });

  it('the catalog says how many lessons each course lets you try', async () => {
    const ai = await course();
    const live = await course();
    await prisma.course.update({ where: { id: live.id }, data: { deliveryMode: 'LIVE_WORKSHOP' } });
    const empty = await aiCourse();
    courses.push(empty.id);
    const listed = async (id: string) => ((await (await get(null, '')).json()) as any).data.find((c: any) => c.id === id).freeLessons;
    expect(await listed(ai.id)).toBe(2);
    expect(await listed(live.id)).toBe(0);
    expect(await listed(empty.id)).toBe(0);
    // A lesson with neither video nor notes would open an empty page: it is not advertised.
    await prisma.lesson.update({ where: { id: ai.ids[1] }, data: { bunnyVideoId: null, conspectusEn: null } });
    expect(await listed(ai.id)).toBe(1);
    await prisma.lesson.update({ where: { id: ai.ids[0] }, data: { bunnyVideoId: null, conspectusEn: null } });
    expect(await listed(ai.id)).toBe(0);
    process.env.FREE_LESSONS_PER_COURSE = '0';
    expect(await listed((await course()).id)).toBe(0);
  });

  it('lessons 1-2 are open without enrollment; lesson 3+ is a locked shell with nothing protected in it', async () => {
    const me = await person();
    const c = await course();
    const res = await get(me, `/${c.id}/curriculum`);
    expect(await res.clone().json().then((b: any) => b.meta)).toEqual({ fullAccess: false });
    const lessons = await lessonsOf(res);
    expect(lessons.map((l) => l.locked)).toEqual([false, false, true, true]);
    expect(lessons[0]).toMatchObject({ assignmentPrompt: 'secret task', conspectusEn: 'secret notes' });
    expect(lessons[0].embedUrl).toBeTruthy();
    for (const l of lessons.slice(2)) expect(l).toMatchObject({ embedUrl: null, thumbnailUrl: null, assignmentPrompt: null, conspectusEn: null, resources: [] });
    expect(JSON.stringify(lessons.slice(2))).not.toMatch(/secret|video-|r\.pdf/);
  });

  it('an enrolled learner sees every lesson unlocked', async () => {
    const me = await person();
    const c = await course();
    await prisma.courseEnrollment.create({ data: { userId: me.id, courseId: c.id } });
    const res = await get(me, `/${c.id}/curriculum`);
    expect(await res.clone().json().then((b: any) => b.meta)).toEqual({ fullAccess: true });
    const lessons = await lessonsOf(res);
    expect(lessons.map((l) => l.locked)).toEqual([false, false, false, false]);
    expect(lessons[3].assignmentPrompt).toBe('secret task');
  });

  it('a draft course, a missing course and a signed-out visitor get nothing; the switch 0 turns the freemium off', async () => {
    const me = await person();
    const draft = await course('DRAFT');
    expect((await get(me, `/${draft.id}/curriculum`)).status).toBe(403);
    expect((await get(me, '/00000000-0000-4000-8000-000000000000/curriculum')).status).toBe(404);
    const c = await course();
    expect((await get(null, `/${c.id}/curriculum`)).status).toBe(401);
    process.env.FREE_LESSONS_PER_COURSE = '0';
    expect((await get(me, `/${c.id}/curriculum`)).status).toBe(403);
  });

  it('a course with no more lessons than the free count keeps its last lesson locked (nothing is given away whole)', async () => {
    const me = await person();
    const c = await aiCourse();
    courses.push(c.id);
    const section = await prisma.courseSection.create({ data: { courseId: c.id, title: 'Only', order: 0 } });
    for (let i = 0; i < 2; i++) await prisma.lesson.create({ data: { sectionId: section.id, title: `L${i}`, order: i, assignmentPrompt: 'secret task' } });
    const lessons = await lessonsOf(await get(me, `/${c.id}/curriculum`));
    expect(lessons.map((l) => l.locked)).toEqual([false, true]);
    const single = await aiCourse();
    courses.push(single.id);
    const s2 = await prisma.courseSection.create({ data: { courseId: single.id, title: 'One', order: 0 } });
    await prisma.lesson.create({ data: { sectionId: s2.id, title: 'Alone', order: 0, assignmentPrompt: 'secret task' } });
    // Nothing is free, but the outline is still shown (one locked lesson, no content).
    const alone = await lessonsOf(await get(me, `/${single.id}/curriculum`));
    expect(alone).toHaveLength(1);
    expect(alone[0]).toMatchObject({ locked: true, assignmentPrompt: null });
  });

  it('two sections with the same order: the free lessons are still the first 2 shown, and progress agrees with the curriculum', async () => {
    const me = await person();
    const c = await aiCourse();
    courses.push(c.id);
    const ids: string[] = [];
    for (const title of ['A', 'B']) {
      const section = await prisma.courseSection.create({ data: { courseId: c.id, title, order: 1 } }); // the same order twice (a deleted section leaves this)
      for (let i = 0; i < 2; i++) ids.push((await prisma.lesson.create({ data: { sectionId: section.id, title: `${title}${i}`, order: i } })).id);
    }
    const lessons = await lessonsOf(await get(me, `/${c.id}/curriculum`));
    expect(lessons.map((l) => l.locked)).toEqual([false, false, true, true]);
    const freeIds = lessons.filter((l) => !l.locked).map((l) => l.id);
    for (const id of ids) expect((await post(me, `/lessons/${id}/progress`, { completed: true })).status).toBe(freeIds.includes(id) ? 200 : 403);
  });

  it('an ended pass / trial still shows the learner\'s own ticks on locked lessons; a trial user gets fullAccess', async () => {
    const me = await person();
    const c = await course();
    await prisma.lessonProgress.create({ data: { userId: me.id, lessonId: c.ids[3], completed: true, completedAt: new Date() } });
    const lessons = await lessonsOf(await get(me, `/${c.id}/curriculum`));
    expect(lessons[3]).toMatchObject({ locked: true, completed: true, embedUrl: null });
    await prisma.learningTrial.create({ data: { userId: me.id, courseId: c.id, endsAt: new Date(Date.now() + 86400000) } });
    const res = await get(me, `/${c.id}/curriculum`);
    expect(await res.clone().json().then((b: any) => b.meta)).toEqual({ fullAccess: true });
    expect((await lessonsOf(res)).map((l) => l.locked)).toEqual([false, false, false, false]);
  });

  it('FREE_LESSONS_PER_COURSE: 1 gives one lesson, 10 is clamped to 5, a typo falls back to 2', async () => {
    const me = await person();
    const c = await course();
    process.env.FREE_LESSONS_PER_COURSE = '1';
    expect((await lessonsOf(await get(me, `/${c.id}/curriculum`))).map((l) => l.locked)).toEqual([false, true, true, true]);
    process.env.FREE_LESSONS_PER_COURSE = '10';
    expect((await lessonsOf(await get(me, `/${c.id}/curriculum`))).map((l) => l.locked)).toEqual([false, false, false, true]); // 4 lessons: the last stays locked
    process.env.FREE_LESSONS_PER_COURSE = 'off';
    expect((await lessonsOf(await get(me, `/${c.id}/curriculum`))).map((l) => l.locked)).toEqual([false, false, true, true]);
  });

  it('progress can be saved on a free lesson only', async () => {
    const me = await person();
    const c = await course();
    expect((await post(me, `/lessons/${c.ids[1]}/progress`, { completed: true })).status).toBe(200);
    expect((await post(me, `/lessons/${c.ids[2]}/progress`, { completed: true })).status).toBe(403);
  });
});
