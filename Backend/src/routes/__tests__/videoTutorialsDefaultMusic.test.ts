// Site background music of video walkthroughs: admin upload/settings (routes/admin/adminVideoTutorials.ts) and the public player read
// (routes/videoTutorialsPublic.ts) that gives it to every tutorial without music of its own. Uses the shared test database; the two
// SiteContent rows it touches are restored afterwards. File storage is mocked.
import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import adminVideoTutorials from '../admin/adminVideoTutorials';
import publicVideoTutorials from '../videoTutorialsPublic';
import publicContent from '../siteContent';

// ts-jest hoists jest.mock above the imports, so the routers above already get the mocked storage.
jest.mock('../../services/integrations/imageStorage', () => ({
  uploadImage: jest.fn(async ({ filename }: { filename: string }) => `https://cdn.test/video-tutorials/${filename}`),
}));

const PAGES = ['video-tutorials-settings', 'video-tutorials-agent'];
const KEY = 'custom:music-test';
let server: Server;
let url: string;
let adminToken: string;
let memberToken: string;
let originals: Awaited<ReturnType<typeof prisma.siteContent.findMany>>;

beforeAll(async () => {
  originals = await prisma.siteContent.findMany({ where: { page: { in: PAGES } } });
  await prisma.siteContent.deleteMany({ where: { page: 'video-tutorials-settings' } });
  // One screen recording without music of its own, next to whatever the agent page already holds.
  const agent = originals.find((o) => o.page === 'video-tutorials-agent');
  const items = { ...((agent?.content as { items?: object } | null)?.items ?? {}), [KEY]: { title: 'Music test', ka: { mp4Url: 'https://cdn.test/a.mp4', srt: '', seconds: 40, renderedAt: '2026-12-17T00:00:00Z', source: 'screen-recording' } } };
  await prisma.siteContent.upsert({ where: { page: 'video-tutorials-agent' }, update: { content: { items } }, create: { page: 'video-tutorials-agent', content: { items } } });
  const admin = await createUser({ adminRole: 'MANAGER' });
  const member = await createUser();
  const token = (user: typeof admin) => jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '5m' });
  adminToken = token(admin); memberToken = token(member);
  const app = express(); app.use(express.json());
  app.use('/api/admin/video-tutorials', adminVideoTutorials); app.use('/api/public/video-tutorials', publicVideoTutorials); app.use('/api/site-content', publicContent); app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await prisma.siteContent.deleteMany({ where: { page: { in: PAGES } } });
  for (const o of originals) {
    await prisma.siteContent.create({ data: { ...o, content: o.content === null ? Prisma.JsonNull : (o.content as Prisma.InputJsonValue) } });
  }
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

const put = (fields: Record<string, string>, file?: Buffer, token = adminToken) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file) form.append('music', new Blob([file]), 'CDC background.mp3');
  return fetch(`${url}/api/admin/video-tutorials/default-music`, { method: 'PUT', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
};
const publicMusic = async () => ((await (await fetch(`${url}/api/public/video-tutorials/${KEY}?lang=ka`)).json()) as { data: { music: unknown } }).data.music;
const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);

it('is for admins only', async () => {
  expect((await put({ volume: '12' }, mp3, '')).status).toBe(401);
  expect((await put({ volume: '12' }, mp3, memberToken)).status).toBe(403);
});

it('needs a file the first time and judges it by its bytes', async () => {
  expect((await put({ volume: '12' })).status).toBe(400);
  expect((await put({ volume: '12' }, Buffer.from('not audio at all'))).status).toBe(400);
  expect(await publicMusic()).toBeNull();
});

it('a screen recording gets the site music once it is uploaded; volume and on/off change without a new file', async () => {
  const saved = await put({ volume: '12', enabled: 'true' }, mp3);
  expect(saved.status).toBe(200);
  const music = await publicMusic() as { url: string; volume: number };
  expect(music.url).toMatch(/^https:\/\/cdn\.test\/video-tutorials\/music-.+\.mp3$/);
  expect(music.volume).toBeCloseTo(0.12);

  expect((await put({ volume: '20', enabled: 'true' })).status).toBe(200);
  expect(await publicMusic()).toEqual({ url: music.url, volume: 0.2 });
  const got = await (await fetch(`${url}/api/admin/video-tutorials/default-music`, { headers: { Authorization: `Bearer ${adminToken}` } })).json() as { data: { music: { name: string } } };
  expect(got.data.music.name).toBe('CDC background.mp3');

  expect((await put({ volume: '20', enabled: 'false' })).status).toBe(200);
  expect(await publicMusic()).toBeNull();
});

it('offers only the languages that really have a video, and serves the one asked for', async () => {
  const row = await prisma.siteContent.findUniqueOrThrow({ where: { page: 'video-tutorials-agent' } });
  const items = (row.content as { items: Record<string, object> }).items;
  const tr = { mp4Url: 'https://cdn.test/tr.mp4', srt: '', seconds: 50, renderedAt: '2026-12-22T00:00:00Z' };
  await prisma.siteContent.update({ where: { page: 'video-tutorials-agent' }, data: { content: { items: { ...items, [KEY]: { ...items[KEY], tr } } } } });
  const read = async (lang: string) => ((await (await fetch(`${url}/api/public/video-tutorials/${KEY}?lang=${lang}`)).json()) as { data: { language: string; availableLanguages: string[]; mp4Url: string } }).data;
  const turkish = await read('tr');
  expect(turkish).toMatchObject({ language: 'tr', mp4Url: 'https://cdn.test/tr.mp4' });
  expect([...turkish.availableLanguages].sort()).toEqual(['ka', 'tr']);
  // German was never recorded: not offered, and asking for it gives a video that exists.
  expect(await read('de')).toMatchObject({ language: 'ka', mp4Url: 'https://cdn.test/a.mp4' });
});

it('rejects an out-of-range volume', async () => {
  expect((await put({ volume: '150' })).status).toBe(400);
});

it('the generic public site-content route does not serve the walkthrough store or its settings', async () => {
  for (const page of PAGES) {
    const body = await (await fetch(`${url}/api/site-content/${page}`)).json() as { data: unknown };
    expect(body.data).toBeNull();
  }
});

it('refuses to report a non-https storage address as saved', async () => {
  const { uploadImage } = jest.requireMock('../../services/integrations/imageStorage') as { uploadImage: jest.Mock };
  uploadImage.mockResolvedValueOnce('http://localhost:4000/uploads/video-tutorials/music.mp3');
  const before = await (await fetch(`${url}/api/admin/video-tutorials/default-music`, { headers: { Authorization: `Bearer ${adminToken}` } })).json();
  expect((await put({ volume: '12', enabled: 'true' }, mp3)).status).toBe(502);
  const after = await (await fetch(`${url}/api/admin/video-tutorials/default-music`, { headers: { Authorization: `Bearer ${adminToken}` } })).json();
  expect(after).toEqual(before);
});
