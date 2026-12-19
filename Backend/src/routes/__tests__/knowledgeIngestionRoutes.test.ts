// Knowledge ingestion and versioning over HTTP, on the real routes and database (model, embeddings and network mocked): only
// admins reach the ingestion endpoints, a bulk import never fetches a non-official address, the upload is versioned (same text =
// DUPLICATE, new text = new version with the old one in the trash and its reason in the admin list), the PUBLIC endpoint never
// carries a document's origin, page-fetching runs share the curator's daily cap, and a folder's staleness period is editable.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import adminKnowledgeRouter from '../admin/adminKnowledge';
import { errorHandler } from '../../middleware/errorHandler';
import { callTextModel } from '../../services/ai/aiAgentService';
import { fetchPublicPage } from '../../services/knowledgeCurator/curatorFetch';
import { CURATOR_DAILY_RUN_CAP } from '../../services/knowledgeCurator/runBudget';
import { clearKnowledgeIndex } from '../../services/knowledgeBase';

jest.mock('../../services/ai/aiAgentService', () => ({ ...jest.requireActual('../../services/ai/aiAgentService'), callTextModel: jest.fn() }));
jest.mock('../../services/ai/azureOpenAiService', () => ({ ...jest.requireActual('../../services/ai/azureOpenAiService'), isAzureOpenAiConfigured: jest.fn(() => true) }));
jest.mock('../../services/courseMentorAgent/embeddings', () => ({ isEmbeddingConfigured: jest.fn(() => false), embedTexts: jest.fn() }));
jest.mock('../../services/knowledgeCurator/curatorFetch', () => ({ ...jest.requireActual('../../services/knowledgeCurator/curatorFetch'), fetchPublicPage: jest.fn() }));
const ai = jest.mocked(callTextModel);
const fetchPage = jest.mocked(fetchPublicPage);

const NOTE = JSON.stringify({
  usable: true, reason: null, title: 'მარშრუტიზაცია Next.js-ში',
  summary: 'ჩანაწერი განმარტავს, როგორ ქმნის საქაღალდეების სტრუქტურა გვერდების მისამართებს და რატომ არის ეს მოსახერხებელი.',
  concepts: [{ term: 'App Router', explanation: 'სისტემა, რომელშიც თითოეული საქაღალდე ერთ მისამართს შეესაბამება.' }, { term: 'layout', explanation: 'საერთო ჩარჩო, რომელიც რამდენიმე გვერდს ერთნაირად აფორმებს.' }],
  workflow: [], example: '', keywordsKa: ['მარშრუტი'], keywordsEn: ['routing'], folderSlug: 'programming-web',
});
const TRANSCRIPT = 'In this lesson we look at how folders define routes and how a layout wraps several pages with shared navigation. '.repeat(4);

const users: string[] = [];
let server: Server;
let base: string;
let n = 0;
beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/admin/knowledge', adminKnowledgeRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
const wipe = async () => {
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { OR: [{ sourceFilename: { startsWith: 'ingest-route--' } }, { sourceFilename: { startsWith: 'distilled--' } }, { sourceFilename: { startsWith: 'import--' } }] } });
  await prisma.auditLog.deleteMany({ where: { action: 'knowledge-curator.run' } });
  clearKnowledgeIndex();
};
beforeEach(async () => {
  await wipe();
  ai.mockReset();
  ai.mockResolvedValue(NOTE);
  fetchPage.mockReset();
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await wipe();
  await prisma.knowledgeFolder.updateMany({ where: { slug: 'programming-web' }, data: { stalenessDays: null } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

async function user(adminRole?: 'MANAGER') {
  const u = await createUser({ role: 'Student', ...(adminRole ? { adminRole } : {}) });
  users.push(u.id);
  return u;
}
type User = Awaited<ReturnType<typeof user>>;
const tokenFor = (u: User) => jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
const call = (u: User | null, method: string, path: string, body?: unknown) =>
  fetch(`${base}/api/admin/knowledge${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.70.${++n % 250}`, ...(u ? { Authorization: `Bearer ${tokenFor(u)}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const json = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;
const folder = async (slug: string) => (await prisma.knowledgeFolder.findUniqueOrThrow({ where: { slug } })).id;
const upload = (u: User, name: string, text: string) => {
  const form = new FormData();
  form.append('file', new Blob([text], { type: 'text/markdown' }), name);
  return fetch(`${base}/api/admin/knowledge/upload`, { method: 'POST', headers: { Authorization: `Bearer ${tokenFor(u)}`, 'X-Forwarded-For': `198.18.71.${++n % 250}` }, body: form });
};

it('only admins reach the ingestion endpoints', async () => {
  const student = await user();
  const web = await folder('programming-web');
  for (const [path, body] of [['/bulk-import', { items: [{ title: 'x title', folderSlug: 'programming-web', content: 'ტექსტი' }] }], ['/discover', { folderId: web }], ['/distill', { title: 'x title', text: TRANSCRIPT, kind: 'transcript', folderId: web }]] as const) {
    expect((await call(null, 'POST', path, body)).status).toBe(401);
    expect((await call(student, 'POST', path, body)).status).toBe(403);
  }
  expect(fetchPage).not.toHaveBeenCalled();
  expect(ai).not.toHaveBeenCalled();
});

it('bulk import: a malformed list is a 400; non-official addresses fail per item and are never fetched', async () => {
  const admin = await user('MANAGER');
  expect((await call(admin, 'POST', '/bulk-import', { items: Array.from({ length: 51 }, (_, i) => ({ title: `t${i} x`, folderSlug: 'programming-web', content: 'c' })) })).status).toBe(400);
  const res = await call(admin, 'POST', '/bulk-import', { items: ['https://169.254.169.254/latest/meta-data/', 'http://nextjs.org/docs/llms.txt', 'https://evil.example.com/x', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'].map((originUrl, i) => ({ title: `Item ${i}`, folderSlug: 'programming-web', originUrl })) });
  expect(res.status).toBe(200);
  expect((await json(res)).data).toMatchObject({ created: 0, failed: 4 });
  expect(fetchPage).not.toHaveBeenCalled();
});

it('the upload is versioned: the same text is a DUPLICATE, a new text replaces the old one, and the trash says why', async () => {
  const admin = await user('MANAGER');
  expect((await upload(admin, 'ingest-route--guide.md', '# Guide\n\nFirst text about variables.')).status).toBe(201);
  const same = await upload(admin, 'ingest-route--guide.md', '# Guide\n\nFirst text about variables.');
  expect(same.status).toBe(200);
  expect((await json(same)).data).toMatchObject({ outcome: 'DUPLICATE', version: 1 });
  const next = await upload(admin, 'ingest-route--guide.md', '# Guide\n\nSecond text about functions.');
  expect(next.status).toBe(201);
  expect((await json(next)).data).toMatchObject({ outcome: 'NEW_VERSION', version: 2, trashed: ['ingest-route--guide.md~v1'] });

  const trash = (await json<{ data: any[] }>(await call(admin, 'GET', '/documents?status=ARCHIVED'))).data.filter((d) => d.sourceFilename.startsWith('ingest-route--'));
  expect(trash).toHaveLength(1);
  expect(trash[0]).toMatchObject({ sourceFilename: 'ingest-route--guide.md~v1', version: 1, trashedReason: 'ჩანაცვლდა განახლებული ვერსიით', supersededBy: { sourceFilename: 'ingest-route--guide.md', version: 2 } });
  expect(trash[0]).toHaveProperty('lastCheckedAt');
  expect(typeof trash[0].trashedAt).toBe('string');
});

it('re-uploading the same text with a new visibility applies it and answers with what the document really is', async () => {
  const admin = await user('MANAGER');
  expect((await upload(admin, 'ingest-route--vis.md', '# Vis\n\nSame text.')).status).toBe(201);
  const form = new FormData();
  form.append('visibility', 'INTERNAL');
  form.append('file', new Blob(['# Vis\n\nSame text.'], { type: 'text/markdown' }), 'ingest-route--vis.md');
  const res = await fetch(`${base}/api/admin/knowledge/upload`, { method: 'POST', headers: { Authorization: `Bearer ${tokenFor(admin)}`, 'X-Forwarded-For': `198.18.72.${++n % 250}` }, body: form });
  expect(res.status).toBe(200);
  expect((await json(res)).data).toMatchObject({ outcome: 'DUPLICATE', visibility: 'INTERNAL', status: 'PUBLISHED' });
  expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'ingest-route--vis.md' } })).visibility).toBe('INTERNAL');
  expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: { startsWith: 'ingest-route--vis.md' } } })).toBe(1);
});

it('a distilled note from a video is PENDING; once verified, the PUBLIC endpoint serves its text but never its origin', async () => {
  const admin = await user('MANAGER');
  const res = await call(admin, 'POST', '/distill', { title: 'Next.js routing', text: TRANSCRIPT, kind: 'transcript', folderId: await folder('programming-web'), originUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
  expect(res.status).toBe(200);
  const { data } = await json(res);
  expect(data).toMatchObject({ outcome: 'CREATED', title: 'მარშრუტიზაცია Next.js-ში' });
  expect(fetchPage).not.toHaveBeenCalled(); // the video is never fetched
  expect((await call(admin, 'PATCH', '/documents', { sourceFilename: data.sourceFilename, status: 'PUBLISHED' })).status).toBe(200);

  const pub = await json<{ data: Array<Record<string, unknown>> }>(await call(null, 'GET', '/'));
  const mine = pub.data.filter((d) => d.sourceFilename === data.sourceFilename);
  expect(mine).toHaveLength(1);
  // exactly these fields: no sourceUrl / sourceDomain / canonicalKey / originContentHash can ever ride along
  expect(Object.keys(mine[0]).sort()).toEqual(['chunkIndex', 'content', 'createdAt', 'id', 'sourceFilename', 'totalChunks', 'updatedAt']);
  expect(JSON.stringify(pub.data)).not.toMatch(/youtube|dQw4w9WgXcQ/i);
});

it('page-fetching runs share the curator\'s daily cap; curated texts alone never use it', async () => {
  const admin = await user('MANAGER');
  await prisma.auditLog.createMany({ data: Array.from({ length: CURATOR_DAILY_RUN_CAP }, () => ({ action: 'knowledge-curator.run', targetType: 'KnowledgeFolder', targetId: 'x', performedById: admin.id })) });
  const discover = await call(admin, 'POST', '/discover', { folderId: await folder('programming-web') });
  expect(discover.status).toBe(429);
  expect((await json(discover)).code).toBe('DAILY_CAP');
  const texts = await call(admin, 'POST', '/bulk-import', { items: [{ title: 'ცვლადები', folderSlug: 'programming-web', content: 'ცვლადი ინახავს მნიშვნელობას.', topic: 'ingest-route-variables' }] });
  expect(texts.status).toBe(200);
  expect((await json(texts)).data).toMatchObject({ created: 1, failed: 0 });
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { canonicalKey: 'topic:programming-web/ingest-route-variables' } });
});

it('a folder\'s staleness period is set and cleared; Aia\'s hub folders do not age', async () => {
  const admin = await user('MANAGER');
  const web = await folder('programming-web');
  expect((await call(admin, 'PATCH', `/folders/${web}`, { stalenessDays: 90 })).status).toBe(200);
  expect((await json<{ data: Array<{ id: string; stalenessDays: number | null }> }>(await call(admin, 'GET', '/folders'))).data.find((f) => f.id === web)?.stalenessDays).toBe(90);
  expect((await call(admin, 'PATCH', `/folders/${web}`, { stalenessDays: 0 })).status).toBe(400);
  expect((await call(admin, 'PATCH', `/folders/${web}`, { stalenessDays: null })).status).toBe(200);
  const hub = await prisma.knowledgeFolder.upsert({ where: { slug: 'aia-links' }, update: {}, create: { slug: 'aia-links', nameKa: 'აიას ბმულები', nameEn: 'Aia links', sortOrder: 940 } });
  const res = await call(admin, 'PATCH', `/folders/${hub.id}`, { stalenessDays: 30 });
  expect(res.status).toBe(422);
  expect((await json(res)).code).toBe('HUB_FOLDER');
});
