/**
 * The admin project editor over HTTP against the real test Postgres: PUT /api/admin/projects/:id saves the edited fields,
 * videos, cover and gallery order; a status-only update keeps the videos; bad input is a 400, not a misleading 404; only
 * admins may edit. The public /api/projects answer carries the videos of a published project only.
 */
import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { BACKEND_URL, JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import adminProjectRoutes from '../admin/adminProjects';
import projectRoutes from '../projects';

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base: string;
let manager: User;
let student: User;
const created: string[] = [];

const photo = (n: number) => `${BACKEND_URL}/uploads/projects/project-${n}.webp`;
const videoFile = `${BACKEND_URL}/uploads/admin-media/video-1734000000000-0b7f3c2e-1d2a-4c55-9a77-1f0e2d3c4b5a.mp4`;
const bearer = (user: User) => ({ Authorization: `Bearer ${jwt.sign({ userId: user.id, role: 'Student', email: user.email }, JWT_SECRET, { algorithm: 'HS256' })}` });

function put(id: string, body: unknown, user: User = manager) {
  return fetch(`${base}/api/admin/projects/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...bearer(user) }, body: JSON.stringify(body) });
}

async function newProject(status: 'DRAFT' | 'PUBLISHED' = 'DRAFT') {
  const project = await prisma.project.create({
    data: {
      title: 'Vibe Coding Camp', date: new Date('2026-07-10'), location: 'Tbilisi', shortDescription: 'A camp.', fullContent: '<p>Old.</p>',
      coverImage: photo(0), galleryImages: [photo(1), photo(2)], status, createdById: manager.id,
    },
  });
  created.push(project.id);
  return project;
}

beforeAll(async () => {
  manager = await createUser({ adminRole: 'MANAGER' });
  student = await createUser();
  const app = express();
  app.use(express.json());
  app.use('/api/admin/projects', adminProjectRoutes);
  app.use('/api/projects', projectRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await prisma.project.deleteMany({ where: { id: { in: created } } });
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

it('saves every editor field: text, date, location, cover, gallery order and videos', async () => {
  const project = await newProject();
  const res = await put(project.id, {
    title: 'Vibe Coding Camp 2026',
    date: '2026-07-12',
    location: 'Batumi',
    shortDescription: 'Two days of building apps.',
    fullContent: '<p>New text.</p><script>alert(1)</script>',
    coverImage: photo(2),
    galleryImages: [photo(0), photo(1)],
    videos: [{ url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Highlights' }, { url: videoFile, title: '' }],
    status: 'PUBLISHED',
  });
  expect(res.status).toBe(200);
  const saved = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
  expect(saved).toMatchObject({ title: 'Vibe Coding Camp 2026', location: 'Batumi', coverImage: photo(2), galleryImages: [photo(0), photo(1)], status: 'PUBLISHED' });
  expect(saved.date.toISOString().slice(0, 10)).toBe('2026-07-12');
  expect(saved.fullContent).not.toContain('<script');
  expect(saved.videos).toEqual([{ url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Highlights' }, { url: videoFile }]);

  // A status-only change (the list's eye button) leaves the videos and the gallery alone.
  expect((await put(project.id, { status: 'DRAFT' })).status).toBe(200);
  const after = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
  expect(after.videos).toEqual(saved.videos);
  expect(after.galleryImages).toEqual(saved.galleryImages);

  const read = (await (await fetch(`${base}/api/admin/projects/${project.id}`, { headers: bearer(manager) })).json()) as { data: { videos: unknown } };
  expect(read.data.videos).toEqual([{ url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Highlights' }, { url: videoFile }]);
});

it('refuses a video file on another host, an unreadable date, and an empty title with 400', async () => {
  const project = await newProject();
  expect((await put(project.id, { videos: [{ url: 'https://evil.example/clip.mp4' }] })).status).toBe(400);
  expect((await put(project.id, { date: 'not a date' })).status).toBe(400);
  expect((await put(project.id, { title: '   ' })).status).toBe(400);
  expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).videos).toEqual([]);
});

it('only admins can read or edit a project', async () => {
  const project = await newProject();
  expect((await put(project.id, { title: 'Hacked' }, student)).status).toBe(403);
  expect((await fetch(`${base}/api/admin/projects/${project.id}`, { headers: bearer(student) })).status).toBe(403);
  expect((await fetch(`${base}/api/admin/projects/${project.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(401);
  expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).title).toBe('Vibe Coding Camp');
});

it('the public answer carries the videos of a published project only', async () => {
  const published = await newProject('PUBLISHED');
  const draft = await newProject('DRAFT');
  await put(published.id, { videos: [{ url: 'https://vimeo.com/76979871', title: 'Recap' }] });
  await put(draft.id, { videos: [{ url: 'https://vimeo.com/76979871' }] });

  const one = (await (await fetch(`${base}/api/projects/${published.id}`)).json()) as { data: { videos: unknown } };
  expect(one.data.videos).toEqual([{ url: 'https://vimeo.com/76979871', title: 'Recap' }]);
  expect((await fetch(`${base}/api/projects/${draft.id}`)).status).toBe(404);
  const list = (await (await fetch(`${base}/api/projects`)).json()) as { data: Array<{ id: string }> };
  expect(list.data.some((p) => p.id === draft.id)).toBe(false);
});

it('a photo must come from our storage; photos the project already shows (older rows) still save', async () => {
  const project = await newProject();
  const res = await put(project.id, { coverImage: 'https://tracker.example/pixel.gif' });
  expect(res.status).toBe(400);
  expect(((await res.json()) as { code: string }).code).toBe('FOREIGN_PHOTO');
  expect((await put(project.id, { galleryImages: [photo(1), 'https://tracker.example/pixel.gif'] })).status).toBe(400);

  const legacy = 'https://legacy.example/old-cover.jpg';
  await prisma.project.update({ where: { id: project.id }, data: { coverImage: legacy } });
  expect((await put(project.id, { coverImage: photo(1), galleryImages: [legacy, photo(2)] })).status).toBe(200);
  expect((await prisma.project.findUniqueOrThrow({ where: { id: project.id } })).galleryImages).toEqual([legacy, photo(2)]);
});

it('caps the write-up length', async () => {
  const project = await newProject();
  expect((await put(project.id, { fullContent: `<p>${'a'.repeat(100_001)}</p>` })).status).toBe(400);
});

it('the public answer leaves out internal fields such as the author id', async () => {
  const project = await newProject('PUBLISHED');
  const one = (await (await fetch(`${base}/api/projects/${project.id}`)).json()) as { data: Record<string, unknown> };
  expect(one.data.createdById).toBeUndefined();
  expect(one.data).toMatchObject({ id: project.id, title: 'Vibe Coding Camp', coverImage: photo(0) });
});
