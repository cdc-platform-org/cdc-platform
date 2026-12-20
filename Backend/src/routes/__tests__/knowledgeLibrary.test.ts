// Knowledge library, end to end on the real routes and the real database (the model, the embeddings and the network are
// mocked): what the PUBLIC endpoint may show, who may use the admin API, folders, documents, Publish + Reindex (chunks,
// embeddings, cache), the curator-draft publishing rules, reindex, freshness and the curator run (limits, daily cap).
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import adminKnowledgeRouter from '../admin/adminKnowledge';
import { CURATOR_DAILY_RUN_CAP } from '../admin/adminKnowledgeLibrary';
import { errorHandler } from '../../middleware/errorHandler';
import { callTextModel } from '../../services/ai/aiAgentService';
import { isAzureOpenAiConfigured } from '../../services/ai/azureOpenAiService';
import { embedTexts, isEmbeddingConfigured } from '../../services/courseMentorAgent/embeddings';
import { fetchPublicPage } from '../../services/knowledgeCurator/curatorFetch';
import { validateOfficialLink } from '../../services/knowledgeCurator/linkValidator';
import { clearKnowledgeIndex, findTopicCoverage } from '../../services/aiaKnowledge';
import { embedPendingChunks, getKnowledgeIndex } from '../../services/knowledgeBase';

jest.mock('../../services/ai/aiAgentService', () => ({ ...jest.requireActual('../../services/ai/aiAgentService'), callTextModel: jest.fn() }));
jest.mock('../../services/ai/azureOpenAiService', () => ({ ...jest.requireActual('../../services/ai/azureOpenAiService'), isAzureOpenAiConfigured: jest.fn(() => true) }));
jest.mock('../../services/courseMentorAgent/embeddings', () => ({ isEmbeddingConfigured: jest.fn(() => true), embedTexts: jest.fn() }));
jest.mock('../../services/knowledgeCurator/curatorFetch', () => ({ ...jest.requireActual('../../services/knowledgeCurator/curatorFetch'), fetchPublicPage: jest.fn() }));
jest.mock('../../services/knowledgeCurator/linkValidator', () => ({ validateOfficialLink: jest.fn() }));
const ai = jest.mocked(callTextModel);
const azureConfigured = jest.mocked(isAzureOpenAiConfigured);
const embeddingsOn = jest.mocked(isEmbeddingConfigured);
const embed = jest.mocked(embedTexts);
const fetchPage = jest.mocked(fetchPublicPage);
const validateLink = jest.mocked(validateOfficialLink);

// Axis 0 = design, axis 1 = programming: a stand-in for the real embedding model.
const fakeVector = (text: string) => [/დიზაინ|design|grafik/i.test(text) ? 1 : 0.05, /პროგრამ|python|code/i.test(text) ? 1 : 0.05, 0.1];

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

beforeEach(async () => {
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } }); // a forced freshness run books a curator run too
  await prisma.cdcKnowledgeDocument.deleteMany({});
  await prisma.knowledgeIssue.deleteMany({});
  await prisma.aiaKnowledgeGap.deleteMany({});
  await prisma.knowledgeFolder.deleteMany({ where: { slug: { notIn: ['design-graphics', 'programming-web', 'video-audio-3d', 'ai-tools', 'business-office', 'uncategorized'] } } });
  clearKnowledgeIndex();
  embeddingsOn.mockReturnValue(true);
  embed.mockReset(); // call counts start at zero in every test
  embed.mockImplementation(async (texts: string[]) => texts.map(fakeVector));
  azureConfigured.mockReturnValue(true);
});

afterEach(() => {
  ai.mockReset();
  fetchPage.mockReset();
  validateLink.mockReset();
  jest.restoreAllMocks();
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.cdcKnowledgeDocument.deleteMany({});
  await prisma.knowledgeIssue.deleteMany({});
  await prisma.aiaKnowledgeGap.deleteMany({});
  await prisma.knowledgeFolder.deleteMany({ where: { slug: { notIn: ['design-graphics', 'programming-web', 'video-audio-3d', 'ai-tools', 'business-office', 'uncategorized'] } } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

async function admin() {
  const u = await createUser({ role: 'Student', adminRole: 'MANAGER' });
  users.push(u.id);
  return u;
}
type User = Awaited<ReturnType<typeof admin>>;
const tokenFor = (user: User) => jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
async function call(user: User | null, method: string, path: string, body?: unknown) {
  return fetch(`${base}/api/admin/knowledge${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.50.${++n % 250}`, ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const json = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;

const folder = async (slug: string) => (await prisma.knowledgeFolder.findUniqueOrThrow({ where: { slug } })).id;
interface Seed { file: string; text?: string; status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; visibility?: 'PUBLIC' | 'INTERNAL'; createdBy?: 'ADMIN' | 'CURATOR_AGENT'; verified?: boolean; extra?: Record<string, unknown> }
async function seed({ file, text = 'გრაფიკული დიზაინის საფუძვლები და ფერები.', status = 'PUBLISHED', visibility = 'PUBLIC', createdBy = 'ADMIN', verified = false, extra = {} }: Seed) {
  const at = verified ? new Date() : null;
  await prisma.cdcKnowledgeDocument.create({ data: { sourceFilename: file, chunkIndex: 0, totalChunks: 1, content: text, status, visibility, createdBy, folderId: await folder('design-graphics'), verifiedAt: at, freshnessCheckedAt: at, ...extra } });
  clearKnowledgeIndex();
}

describe('the PUBLIC endpoint GET /api/admin/knowledge', () => {
  it('serves only PUBLISHED + PUBLIC documents, and only the fields the assistant needs', async () => {
    await seed({ file: 'public.md', text: 'PUBLIC TEXT' });
    await seed({ file: 'draft.md', text: 'DRAFT TEXT', status: 'DRAFT', createdBy: 'CURATOR_AGENT' });
    await seed({ file: 'archived.md', text: 'ARCHIVED TEXT', status: 'ARCHIVED' });
    await seed({ file: 'internal.md', text: 'INTERNAL TEXT', visibility: 'INTERNAL' });
    await seed({ file: 'draft-internal.md', text: 'BOTH TEXT', status: 'DRAFT', visibility: 'INTERNAL' });
    const res = await call(null, 'GET', '/');
    expect(res.status).toBe(200);
    const { data } = await json<{ data: Array<Record<string, unknown>> }>(res);
    expect(data.map((d) => d.sourceFilename)).toEqual(['public.md']);
    expect(Object.keys(data[0]).sort()).toEqual(['chunkIndex', 'content', 'createdAt', 'id', 'sourceFilename', 'totalChunks', 'updatedAt']);
    expect(JSON.stringify(data)).not.toMatch(/DRAFT TEXT|ARCHIVED TEXT|INTERNAL TEXT|BOTH TEXT|createdBy|sourceGapId/);
  });

  it('a draft appears on it only after an admin publishes it (and disappears when it is archived or made internal)', async () => {
    const user = await admin();
    await seed({ file: 'note.md', text: 'Design note', status: 'DRAFT', createdBy: 'CURATOR_AGENT', verified: true });
    const visible = async () => (await json<{ data: Array<{ sourceFilename: string }> }>(await call(null, 'GET', '/'))).data.map((d) => d.sourceFilename);
    expect(await visible()).toEqual([]);
    expect((await call(user, 'PATCH', '/documents', { sourceFilename: 'note.md', status: 'PUBLISHED' })).status).toBe(200);
    expect(await visible()).toEqual(['note.md']);
    await call(user, 'PATCH', '/documents', { sourceFilename: 'note.md', visibility: 'INTERNAL' });
    expect(await visible()).toEqual([]);
    await call(user, 'PATCH', '/documents', { sourceFilename: 'note.md', visibility: 'PUBLIC', status: 'ARCHIVED' });
    expect(await visible()).toEqual([]);
  });
});

describe('admin API access', () => {
  it('needs login and the admin tier on every endpoint', async () => {
    const student = await createUser({ role: 'Student' });
    users.push(student.id);
    const calls: Array<[string, string, unknown?]> = [
      ['GET', '/folders'], ['POST', '/folders', { nameKa: 'x' }], ['PATCH', '/folders/00000000-0000-4000-8000-000000000000', { nameKa: 'y' }],
      ['GET', '/documents'], ['PATCH', '/documents', { sourceFilename: 'a', status: 'PUBLISHED' }], ['POST', '/reindex', {}],
      ['GET', '/curator/status'], ['POST', '/curator/run', { topic: 'python' }], ['POST', '/curator/freshness', {}],
      ['GET', '/issues'], ['POST', '/issues/trash', { ids: ['00000000-0000-4000-8000-000000000000'] }], ['POST', '/issues/00000000-0000-4000-8000-000000000000/ignore', {}],
    ];
    for (const [method, path, body] of calls) {
      expect((await call(null, method, path, body)).status).toBe(401);
      expect((await call(student, method, path, body)).status).toBe(403);
    }
    expect(fetchPage).not.toHaveBeenCalled();
    expect(ai).not.toHaveBeenCalled();
  });

  it('refuses unknown body keys, so nothing can be written that the admin UI does not offer', async () => {
    const user = await admin();
    await seed({ file: 'a.md' });
    for (const extra of [{ createdBy: 'ADMIN' }, { sourceGapId: '00000000-0000-4000-8000-000000000000' }, { verifiedAt: new Date().toISOString() }]) {
      expect((await call(user, 'PATCH', '/documents', { sourceFilename: 'a.md', ...extra })).status).toBe(400);
    }
    expect((await call(user, 'POST', '/curator/run', { topic: 'python', status: 'PUBLISHED' })).status).toBe(400);
    expect((await call(user, 'POST', '/curator/run', { topic: 'python', materialType: 'EXE' })).status).toBe(400);
    expect((await call(user, 'POST', '/curator/run', { topic: 'python', folderId: 'not-a-uuid' })).status).toBe(400);
  });
});

describe('folders', () => {
  it('lists the six standard folders with counts of documents (not rows), and files old documents under "uncategorized"', async () => {
    const user = await admin();
    await prisma.cdcKnowledgeDocument.createMany({ data: [0, 1, 2].map((i) => ({ sourceFilename: 'unfiled.md', chunkIndex: i, totalChunks: 3, content: `part ${i}`, folderId: null })) });
    await seed({ file: 'one.md' });
    await seed({ file: 'two.md', status: 'DRAFT' });
    await seed({ file: 'three.md', visibility: 'INTERNAL' });
    const { data } = await json<{ data: Array<{ slug: string; counts: { published: number; draft: number; archived: number; internal: number } }> }>(await call(user, 'GET', '/folders'));
    expect(data.map((f) => f.slug)).toEqual(['design-graphics', 'programming-web', 'video-audio-3d', 'ai-tools', 'business-office', 'uncategorized']);
    expect(data.find((f) => f.slug === 'design-graphics')?.counts).toEqual({ published: 2, draft: 1, archived: 0, internal: 1 });
    expect(data.find((f) => f.slug === 'uncategorized')?.counts.published).toBe(1); // 3 rows, ONE document
  });

  it('creates, renames and nests folders, and refuses a loop', async () => {
    const user = await admin();
    const created = await json<{ data: { id: string; slug: string } }>(await call(user, 'POST', '/folders', { nameKa: 'მონაცემთა ანალიტიკა', nameEn: 'Data Analytics' }));
    expect(created.data.slug).toBe('data-analytics');
    const georgianOnly = await json<{ data: { slug: string } }>(await call(user, 'POST', '/folders', { nameKa: 'ახალი საქაღალდე' }));
    expect(georgianOnly.data.slug).toMatch(/^folder-[0-9a-f]{6}/);
    const child = await json<{ data: { id: string } }>(await call(user, 'POST', '/folders', { nameKa: 'ქვე', nameEn: 'Sub', parentId: created.data.id }));
    expect((await call(user, 'PATCH', `/folders/${created.data.id}`, { nameKa: 'ანალიტიკა' })).status).toBe(200);
    expect((await prisma.knowledgeFolder.findUniqueOrThrow({ where: { id: created.data.id } })).nameKa).toBe('ანალიტიკა');
    expect((await call(user, 'PATCH', `/folders/${created.data.id}`, { parentId: child.data.id })).status).toBe(422); // under its own subfolder
    expect((await call(user, 'PATCH', `/folders/${created.data.id}`, { parentId: created.data.id })).status).toBe(422);
    expect((await call(user, 'PATCH', '/folders/00000000-0000-4000-8000-000000000000', { nameKa: 'x' })).status).toBe(404);
    expect((await call(user, 'POST', '/folders', { nameKa: '   ' })).status).toBe(400);
    expect((await call(user, 'POST', '/folders', { nameKa: 'x', parentId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
  });
});

describe('documents: list, filters, edit', () => {
  it('lists documents with every status for the admin, filtered by folder (with subfolders), status, type and text', async () => {
    const user = await admin();
    const sub = await json<{ data: { id: string } }>(await call(user, 'POST', '/folders', { nameKa: 'ქვე', nameEn: 'Design sub', parentId: await folder('design-graphics') }));
    await seed({ file: 'a.md', text: 'Photoshop layers', extra: { title: 'Photoshop', folderId: sub.data.id, resourceType: 'OFFICIAL_DOCS' } });
    await seed({ file: 'b.md', text: 'Python loops', status: 'DRAFT', extra: { folderId: await folder('programming-web') } });
    await seed({ file: 'c.md', text: 'Secret internal text', visibility: 'INTERNAL' });
    const list = async (query = '') => (await json<{ data: Array<{ sourceFilename: string }> }>(await call(user, 'GET', `/documents${query}`))).data.map((d) => d.sourceFilename).sort();
    expect(await list()).toEqual(['a.md', 'b.md', 'c.md']);
    expect(await list(`?folderId=${await folder('design-graphics')}`)).toEqual(['a.md', 'c.md']); // a.md is in a SUBfolder
    expect(await list('?status=DRAFT')).toEqual(['b.md']);
    expect(await list('?visibility=INTERNAL')).toEqual(['c.md']);
    expect(await list('?type=OFFICIAL_DOCS')).toEqual(['a.md']);
    expect(await list('?q=photoshop')).toEqual(['a.md']);
    expect((await call(user, 'GET', '/documents?status=NOPE')).status).toBe(400);
  });

  it('moves a document, edits the text of a single-part document only, and rejects empty / unknown tools', async () => {
    const user = await admin();
    await seed({ file: 'edit.md', text: 'old text' });
    await prisma.cdcKnowledgeDocument.createMany({ data: [0, 1].map((i) => ({ sourceFilename: 'multi.md', chunkIndex: i, totalChunks: 2, content: `part ${i}` })) });
    const patch = (body: Record<string, unknown>) => call(user, 'PATCH', '/documents', body);
    expect((await patch({ sourceFilename: 'edit.md', folderId: await folder('ai-tools'), title: 'My title', content: 'new text' })).status).toBe(200);
    const row = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'edit.md' } });
    expect(row).toMatchObject({ content: 'new text', title: 'My title', folderId: await folder('ai-tools') });
    expect((await patch({ sourceFilename: 'multi.md', content: 'x' })).status).toBe(422); // multi-part: upload a new version instead
    expect((await patch({ sourceFilename: 'edit.md', content: '   ' })).status).toBe(422);
    expect((await patch({ sourceFilename: 'edit.md', toolKey: 'notatool' })).status).toBe(422);
    expect((await patch({ sourceFilename: 'edit.md', toolKey: 'figma' })).status).toBe(200);
    expect((await patch({ sourceFilename: 'missing.md', status: 'PUBLISHED' })).status).toBe(404);
    expect((await patch({ sourceFilename: 'edit.md', folderId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
  });
});

describe('Publish + Reindex: chunks, embeddings, cache, coverage', () => {
  it('publishing a draft chunks it, embeds the chunks, clears the cache and makes Aia\'s coverage see it at once', async () => {
    const user = await admin();
    await seed({ file: 'design.md', text: 'გრაფიკული დიზაინის საფუძვლები.\n\nფერები და ტიპოგრაფია დიზაინში.', status: 'DRAFT', createdBy: 'CURATOR_AGENT', verified: true });
    expect((await findTopicCoverage('გრაფიკული დიზაინი')).covered).toBe(false); // warms the cache: a draft is invisible
    embed.mockClear(); // (the line above embedded the question; what follows is the document's own chunk)
    const res = await call(user, 'PATCH', '/documents', { sourceFilename: 'design.md', status: 'PUBLISHED' });
    expect(res.status).toBe(200);
    expect((await json<{ data: { indexing: { chunks: number; embedding: string } } }>(res)).data.indexing).toEqual({ chunks: 1, embedding: 'done' });
    const chunks = await prisma.cdcKnowledgeChunk.findMany({ where: { document: { sourceFilename: 'design.md' } } });
    expect(chunks).toHaveLength(1);
    expect(chunks[0].embedding).toHaveLength(3);
    expect(chunks[0].embeddingModel).not.toBeUndefined();
    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0][0].join(' ')).toContain('გრაფიკული დიზაინის საფუძვლები');
    expect((await findTopicCoverage('გრაფიკული დიზაინი')).covered).toBe(true);
  });

  it('a text edit of a published document is re-chunked and re-embedded; so is a move (vectors carry the title and folder path)', async () => {
    const user = await admin();
    await seed({ file: 'p.md', text: 'old design text' });
    await call(user, 'PATCH', '/documents', { sourceFilename: 'p.md', status: 'PUBLISHED', content: 'new design text' });
    embed.mockClear();
    await call(user, 'PATCH', '/documents', { sourceFilename: 'p.md', content: 'another design text' });
    expect(embed).toHaveBeenCalledTimes(1);
    expect((await prisma.cdcKnowledgeChunk.findFirstOrThrow({ where: { document: { sourceFilename: 'p.md' } } })).content).toBe('another design text');
    embed.mockClear();
    await call(user, 'PATCH', '/documents', { sourceFilename: 'p.md', folderId: await folder('ai-tools') });
    expect(embed).toHaveBeenCalledTimes(1);
    embed.mockClear();
    await call(user, 'PATCH', '/documents', { sourceFilename: 'p.md', visibility: 'PUBLIC' }); // nothing that a vector carries changed
    expect(embed).not.toHaveBeenCalled();
  });

  it('when the embedding service is unavailable the document is still published and found by keywords', async () => {
    const user = await admin();
    embeddingsOn.mockReturnValue(false);
    await seed({ file: 'k.md', text: 'გრაფიკული დიზაინი', status: 'DRAFT' });
    const res = await call(user, 'PATCH', '/documents', { sourceFilename: 'k.md', status: 'PUBLISHED' });
    expect((await json<{ data: { indexing: { embedding: string } } }>(res)).data.indexing.embedding).toBe('unavailable');
    expect((await findTopicCoverage('გრაფიკული დიზაინი')).covered).toBe(true);
    expect((await prisma.cdcKnowledgeChunk.findFirstOrThrow({ where: { document: { sourceFilename: 'k.md' } } })).embedding).toEqual([]);
  });

  it('a failing embedding call never blocks publishing', async () => {
    const user = await admin();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    embed.mockRejectedValue(new Error('azure down'));
    await seed({ file: 'f.md', text: 'design', status: 'DRAFT' });
    const res = await call(user, 'PATCH', '/documents', { sourceFilename: 'f.md', status: 'PUBLISHED' });
    expect(res.status).toBe(200);
    expect((await json<{ data: { indexing: { embedding: string } } }>(res)).data.indexing.embedding).toBe('unavailable');
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'f.md' } })).status).toBe('PUBLISHED');
  });

  it('the reindex button chunks published documents that have no chunks yet and embeds a batch; INTERNAL / DRAFT are never embedded', async () => {
    const user = await admin();
    await seed({ file: 'old1.md', text: 'design one' });
    await seed({ file: 'old2.md', text: 'python two' });
    await seed({ file: 'draft.md', text: 'design draft', status: 'DRAFT' });
    await seed({ file: 'internal.md', text: 'design internal', visibility: 'INTERNAL' });
    const { data } = await json<{ data: { chunkedDocuments: number; embedded: number; remaining: number; configured: boolean } }>(await call(user, 'POST', '/reindex', {}));
    expect(data).toMatchObject({ chunkedDocuments: 2, embedded: 2, remaining: 0, configured: true });
    const embedded = await prisma.cdcKnowledgeChunk.findMany({ where: { embedding: { isEmpty: false } }, include: { document: true } });
    expect(embedded.map((c) => c.document.sourceFilename).sort()).toEqual(['old1.md', 'old2.md']);
    expect(embed.mock.calls.flat().flat().join(' ')).not.toMatch(/draft|internal/);
    embed.mockClear();
    expect((await json<{ data: { embedded: number } }>(await call(user, 'POST', '/reindex', {}))).data.embedded).toBe(0); // idempotent
    expect(embed).not.toHaveBeenCalled();
  });

  it('reindex reports "not configured" instead of failing when there is no embedding deployment', async () => {
    const user = await admin();
    embeddingsOn.mockReturnValue(false);
    await seed({ file: 'x.md', text: 'design' });
    expect((await json<{ data: { configured: boolean; embedded: number } }>(await call(user, 'POST', '/reindex', {}))).data).toMatchObject({ configured: false, embedded: 0 });
  });
});

describe('publishing rules for curator drafts and links an admin types', () => {
  const draft = (file: string, over: Partial<Seed> = {}) => seed({ file, text: 'Design tool note', status: 'DRAFT', createdBy: 'CURATOR_AGENT', ...over });

  it('a curator draft whose links were never verified cannot be published; a broken one cannot either', async () => {
    const user = await admin();
    await draft('unverified.md', { verified: false });
    const res = await call(user, 'PATCH', '/documents', { sourceFilename: 'unverified.md', status: 'PUBLISHED' });
    expect(res.status).toBe(422);
    expect((await json<{ code: string }>(res)).code).toBe('NOT_VERIFIED');

    await draft('broken.md', { verified: true });
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: 'broken.md' }, data: { freshnessCheckedAt: new Date(Date.now() + 1000) } });
    const broken = await call(user, 'PATCH', '/documents', { sourceFilename: 'broken.md', status: 'PUBLISHED' });
    expect((await json<{ code: string }>(broken)).code).toBe('LINK_BROKEN');
    expect(await prisma.cdcKnowledgeDocument.count({ where: { status: 'PUBLISHED' } })).toBe(0);
  });

  it('a link typed by an admin is verified live first: refused links are not saved, accepted ones set the verification time', async () => {
    const user = await admin();
    await seed({ file: 'tool.md', text: 'Figma note' });
    validateLink.mockResolvedValueOnce({ ok: false, finalUrl: null, status: null, reason: 'NOT_ALLOWED: the host is not on the list', checkedAt: new Date() });
    const bad = await call(user, 'PATCH', '/documents', { sourceFilename: 'tool.md', officialInstallUrl: 'https://evil.example/figma.exe' });
    expect(bad.status).toBe(422);
    expect((await json<{ code: string }>(bad)).code).toBe('LINK_REJECTED');
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'tool.md' } })).officialInstallUrl).toBeNull();

    const when = new Date();
    validateLink.mockResolvedValueOnce({ ok: true, finalUrl: 'https://www.figma.com/downloads/', status: 200, reason: null, checkedAt: when });
    expect((await call(user, 'PATCH', '/documents', { sourceFilename: 'tool.md', officialInstallUrl: 'https://www.figma.com/downloads/', toolKey: 'figma' })).status).toBe(200);
    expect(await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'tool.md' } })).toMatchObject({ officialInstallUrl: 'https://www.figma.com/downloads/', toolKey: 'figma', verifiedAt: when, freshnessCheckedAt: when });
    expect(validateLink).toHaveBeenCalledTimes(2);

    expect((await call(user, 'PATCH', '/documents', { sourceFilename: 'tool.md', officialInstallUrl: null })).status).toBe(200); // clearing needs no check
    expect(validateLink).toHaveBeenCalledTimes(2);
  });
});

describe('freshness: "check for updates"', () => {
  it('re-verifies links, marks a failed one broken (not archived), and a later pass clears it', async () => {
    const user = await admin();
    await seed({ file: 'ok.md', text: 'ok', extra: { sourceUrl: 'https://docs.python.org/3/', title: 'ok' }, verified: true });
    await seed({ file: 'dead.md', text: 'dead', extra: { sourceUrl: 'https://help.figma.com/gone', officialInstallUrl: 'https://www.figma.com/downloads/', title: 'dead' }, verified: true });
    await seed({ file: 'nolink.md', text: 'no links' });
    validateLink.mockImplementation(async (url: string) => (url.includes('/gone') ? { ok: false, finalUrl: null, status: 404, reason: 'HTTP_ERROR: HTTP 404', checkedAt: new Date() } : { ok: true, finalUrl: url, status: 200, reason: null, checkedAt: new Date() }));
    const first = await json<{ data: { checked: number; ok: number; broken: Array<{ sourceFilename: string; url: string }> } }>(await call(user, 'POST', '/curator/freshness', { force: true }));
    expect(first.data).toMatchObject({ checked: 2, ok: 1 });
    expect(first.data.broken).toEqual([expect.objectContaining({ sourceFilename: 'dead.md', url: 'https://help.figma.com/gone' })]);
    const view = async (file: string) => (await json<{ data: Array<{ sourceFilename: string; linkState: string; status: string }> }>(await call(user, 'GET', '/documents'))).data.find((d) => d.sourceFilename === file);
    expect(await view('dead.md')).toMatchObject({ linkState: 'broken', status: 'PUBLISHED' });
    expect(await view('ok.md')).toMatchObject({ linkState: 'verified' });
    expect(await view('nolink.md')).toMatchObject({ linkState: 'none' });

    validateLink.mockImplementation(async (url: string) => ({ ok: true, finalUrl: url, status: 200, reason: null, checkedAt: new Date() }));
    await call(user, 'POST', '/curator/freshness', { force: true });
    expect(await view('dead.md')).toMatchObject({ linkState: 'verified' });
  });

  it('a forced run books a curator run; with the daily budget used up it still checks links but distils nothing', async () => {
    const user = await admin();
    // a derived note whose text source has changed: the only case where a freshness run calls the model
    const url = 'https://nextjs.org/docs/llms.txt';
    await seed({ file: 'map.md', text: 'map', extra: { sourceUrl: url, title: 'map', createdBy: 'CURATOR_AGENT', canonicalKey: `url:${url}`, originContentHash: 'the-old-text' }, verified: true });
    fetchPage.mockImplementation(async () => ({ requestedUrl: url, finalUrl: url, status: 200, contentType: 'text/plain', bytes: 8, text: 'new text' }));
    ai.mockResolvedValue('not a note'); // refused, so the source still counts as changed at the next run
    await call(user, 'POST', '/curator/freshness', { force: true });
    expect(ai).toHaveBeenCalled(); // within the budget it tries
    ai.mockClear();
    expect(await prisma.auditLog.count({ where: { action: 'knowledge-curator.run', performedById: user.id, targetId: 'freshness' } })).toBe(1);
    await prisma.auditLog.createMany({ data: Array.from({ length: CURATOR_DAILY_RUN_CAP }, () => ({ action: 'knowledge-curator.run', targetType: 'test', targetId: 'cap', performedById: user.id })) });
    const res = await call(user, 'POST', '/curator/freshness', { force: true });
    expect(res.status).toBe(200);
    expect((await json<{ data: { checked: number; changedNotUpdated: string[] } }>(res)).data).toMatchObject({ checked: 1, changedNotUpdated: ['map.md'] });
    expect(ai).not.toHaveBeenCalled();
  });

  it('a click while another check runs is refused without using up a run', async () => {
    const user = await admin();
    await seed({ file: 'ok.md', text: 'ok', extra: { sourceUrl: 'https://docs.python.org/3/', title: 'ok' }, verified: true });
    let second: Response | undefined;
    validateLink.mockImplementation(async (link: string) => {
      second ??= (await call(user, 'POST', '/curator/freshness', { force: true })) as unknown as Response;
      return { ok: true, finalUrl: link, status: 200, reason: null, checkedAt: new Date() };
    });
    await call(user, 'POST', '/curator/freshness', { force: true });
    expect(second?.status).toBe(409);
    expect(await prisma.auditLog.count({ where: { action: 'knowledge-curator.run', performedById: user.id } })).toBe(1);
  });

  it('without force only links not checked for 7 days are due, and one call checks a bounded number', async () => {
    const user = await admin();
    await seed({ file: 'fresh.md', extra: { sourceUrl: 'https://docs.python.org/3/' }, verified: true });
    await seed({ file: 'stale.md', extra: { sourceUrl: 'https://docs.python.org/4/' }, verified: true });
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: 'stale.md' }, data: { freshnessCheckedAt: new Date(Date.now() - 8 * 24 * 3600 * 1000), verifiedAt: new Date(Date.now() - 8 * 24 * 3600 * 1000) } });
    validateLink.mockResolvedValue({ ok: true, finalUrl: 'x', status: 200, reason: null, checkedAt: new Date() });
    const { data } = await json<{ data: { checked: number; notDue: number } }>(await call(user, 'POST', '/curator/freshness', {}));
    expect(data).toMatchObject({ checked: 1, notDue: 1 });
  });
});

describe('the problem-materials queue ("პრობლემური მასალები")', () => {
  it('a broken link found by "check for updates" is queued, not trashed; the admin trashes it and its vectors go with it', async () => {
    const user = await admin();
    await seed({ file: 'dead.md', text: 'dead', extra: { sourceUrl: 'https://help.figma.com/gone', title: 'Figma-ს ძველი გვერდი' }, verified: true });
    const doc = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'dead.md' } });
    await prisma.cdcKnowledgeChunk.create({ data: { documentId: doc.id, chunkIndex: 0, content: 'dead', embedding: [0.1, 0.2, 0.3], tokenCount: 1 } });
    validateLink.mockResolvedValue({ ok: false, finalUrl: null, status: 404, reason: 'HTTP_ERROR: HTTP 404', checkedAt: new Date() });

    const run = await json<{ data: { trashed: string[]; issues: { open: number; brokenLinks: number } } }>(await call(user, 'POST', '/curator/freshness', { force: true }));
    expect(run.data.trashed).toEqual([]);
    expect(run.data.issues).toMatchObject({ open: 1, brokenLinks: 1 });

    const list = await json<{ data: { total: number; items: Array<Record<string, unknown>> } }>(await call(user, 'GET', '/issues'));
    expect(list.data.total).toBe(1);
    expect(list.data.items[0]).toMatchObject({ sourceFilename: 'dead.md', title: 'Figma-ს ძველი გვერდი', issueType: 'BROKEN_LINK', reason: 'ბმული გატეხილია (404)', docStatus: 'PUBLISHED', folderPath: expect.any(String) });
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { id: doc.id } })).status).toBe('PUBLISHED');

    const res = await call(user, 'POST', '/issues/trash', { ids: [list.data.items[0].id] });
    expect(res.status).toBe(200);
    expect((await json<{ data: { trashed: Array<{ sourceFilename: string }> } }>(res)).data.trashed.map((t) => t.sourceFilename)).toEqual(['dead.md']);
    expect(await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { id: doc.id } })).toMatchObject({ status: 'ARCHIVED', trashedReason: 'პრობლემური მასალა (გატეხილი ბმული): ბმული გატეხილია (404)' });
    expect(await prisma.cdcKnowledgeChunk.count({ where: { documentId: doc.id } })).toBe(0);
    expect((await json<{ data: { total: number } }>(await call(user, 'GET', '/issues'))).data.total).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'knowledge-issue.trash', performedById: user.id } })).toBe(1);
  });

  it('ignore hides a problem; bad ids and bodies are refused', async () => {
    const user = await admin();
    await seed({ file: 'old.md', text: 'old', extra: { reviewedAt: new Date(Date.now() - 400 * 24 * 3600 * 1000) } });
    validateLink.mockResolvedValue({ ok: true, finalUrl: 'x', status: 200, reason: null, checkedAt: new Date() });
    await call(user, 'POST', '/curator/freshness', {});
    const [item] = (await json<{ data: { items: Array<{ id: string; issueType: string }> } }>(await call(user, 'GET', '/issues'))).data.items;
    expect(item.issueType).toBe('OUTDATED');
    expect((await call(user, 'POST', `/issues/${item.id}/ignore`, {})).status).toBe(200);
    expect((await json<{ data: { total: number } }>(await call(user, 'GET', '/issues'))).data.total).toBe(0);
    expect((await call(user, 'POST', `/issues/${item.id}/ignore`, {})).status).toBe(404); // already ignored
    expect((await call(user, 'POST', '/issues/not-a-uuid/ignore', {})).status).toBe(400);
    for (const body of [{}, { ids: [] }, { ids: ['x'] }, { ids: Array.from({ length: 101 }, () => '00000000-0000-4000-8000-000000000000') }, { ids: [item.id], force: true }]) {
      expect((await call(user, 'POST', '/issues/trash', body)).status).toBe(400);
    }
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'old.md' } })).status).toBe('PUBLISHED');
  });
});

describe('the curator run endpoint', () => {
  const goodNote = JSON.stringify({ usable: true, reason: null, title: 'Python', whatItIs: 'პროგრამირების ენა დამწყებთათვის.', usedFor: 'გამოიყენება ავტომატიზაციისთვის.', mainTopics: ['ცვლადები', 'ციკლები'], keywordsKa: ['პითონი'], keywordsEn: ['python'], folderSlug: 'programming-web' });
  const page = (url: string) => ({ requestedUrl: url, finalUrl: url, status: 200, contentType: 'text/html', bytes: 900, text: 'Python is a programming language. '.repeat(20) });

  it('status: tells the admin what the curator can do now', async () => {
    const user = await admin();
    const { data } = await json<{ data: Record<string, unknown> }>(await call(user, 'GET', '/curator/status'));
    expect(data).toMatchObject({ aiConfigured: true, embeddingsConfigured: true, searchProvider: null, runsLeftToday: CURATOR_DAILY_RUN_CAP });
    expect(Number(data.registryEntries)).toBeGreaterThan(10);
  });

  it('runs for a gap: drafts the entry (DRAFT, PUBLIC, CURATOR_AGENT, linked to the gap), never published, books the run', async () => {
    const user = await admin();
    const gap = await prisma.aiaKnowledgeGap.create({ data: { topicKey: 'python', topic: 'Python', language: 'en', moduleHints: ['Variables'] } });
    fetchPage.mockImplementation(async (url: string) => page(url));
    ai.mockResolvedValue(goodNote);
    const res = await call(user, 'POST', '/curator/run', { gapId: gap.id });
    expect(res.status).toBe(200);
    const { data } = await json<{ data: { created: Array<{ sourceFilename: string; folderSlug: string }>; pagesFetched: number } }>(res);
    expect(data.created.map((c) => c.sourceFilename)).toEqual(['curator--python.md']);
    expect(data.pagesFetched).toBeLessThanOrEqual(4);
    const row = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'curator--python.md' } });
    expect(row).toMatchObject({ status: 'DRAFT', visibility: 'PUBLIC', createdBy: 'CURATOR_AGENT', sourceGapId: gap.id, toolKey: 'python', resourceType: 'OFFICIAL_INSTALL' });
    expect(row.verifiedAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'knowledge-curator.run', performedById: user.id } })).toBe(1);
    // ...and it is invisible to the public until an admin publishes it
    expect((await json<{ data: unknown[] }>(await call(null, 'GET', '/'))).data).toEqual([]);
  });

  it('answers 404 for an unknown gap, 400 without a topic, 501 when the AI is not configured', async () => {
    const user = await admin();
    expect((await call(user, 'POST', '/curator/run', { gapId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
    expect((await call(user, 'POST', '/curator/run', {})).status).toBe(400);
    azureConfigured.mockReturnValue(false);
    const res = await call(user, 'POST', '/curator/run', { topic: 'python' });
    expect(res.status).toBe(501);
    expect((await json<{ code: string }>(res)).code).toBe('AI_NOT_CONFIGURED');
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it('stops at the daily cap without calling anything', async () => {
    const user = await admin();
    await prisma.auditLog.createMany({ data: Array.from({ length: CURATOR_DAILY_RUN_CAP }, () => ({ action: 'knowledge-curator.run', targetType: 'AiaKnowledgeGap', targetId: 'topic', performedById: user.id })) });
    const res = await call(user, 'POST', '/curator/run', { topic: 'python' });
    expect(res.status).toBe(429);
    expect((await json<{ code: string }>(res)).code).toBe('DAILY_CAP');
    expect(fetchPage).not.toHaveBeenCalled();
    expect(ai).not.toHaveBeenCalled();
    expect((await json<{ data: { runsLeftToday: number } }>(await call(user, 'GET', '/curator/status'))).data.runsLeftToday).toBe(0);
  });

  it('parallel requests cannot all slip under the cap: the run is booked first, then the cap is checked on the count that includes it', async () => {
    const user = await admin();
    await prisma.auditLog.createMany({ data: Array.from({ length: CURATOR_DAILY_RUN_CAP - 1 }, () => ({ action: 'knowledge-curator.run', targetType: 'AiaKnowledgeGap', targetId: 'topic', performedById: user.id })) });
    fetchPage.mockImplementation(async (url: string) => page(url));
    ai.mockResolvedValue(goodNote);
    const statuses = (await Promise.all([1, 2, 3].map(() => call(user, 'POST', '/curator/run', { topic: 'python' })))).map((res) => res.status);
    expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(1);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(2);
  });
});

describe('upload: a re-upload never changes who can see a document by accident', () => {
  const upload = async (user: User, name: string, text: string, fields: Record<string, string> = {}) => {
    const form = new FormData();
    form.append('file', new Blob([text], { type: 'text/markdown' }), name);
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    return fetch(`${base}/api/admin/knowledge/upload`, { method: 'POST', headers: { Authorization: `Bearer ${tokenFor(user)}`, 'X-Forwarded-For': `198.18.90.${++n % 250}` }, body: form });
  };
  const stored = (file: string) => prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: file } });

  it('a new file is PUBLISHED + PUBLIC by default; the admin can choose INTERNAL', async () => {
    const user = await admin();
    expect((await upload(user, 'fresh.md', '# Design\n\nColour and layout basics for beginners.')).status).toBe(201);
    expect(await stored('fresh.md')).toMatchObject({ status: 'PUBLISHED', visibility: 'PUBLIC', createdBy: 'ADMIN' });
    expect((await upload(user, 'private.md', '# Notes\n\nInternal planning notes.', { visibility: 'INTERNAL' })).status).toBe(201);
    expect(await stored('private.md')).toMatchObject({ visibility: 'INTERNAL' });
  });

  it('re-uploading an INTERNAL file without choosing a visibility keeps it INTERNAL, in its folder, and does not index it', async () => {
    const user = await admin();
    await seed({ file: 'plan.md', text: 'old internal plan', visibility: 'INTERNAL', extra: { title: 'Plan' } });
    const res = await upload(user, 'plan.md', '# Plan\n\nNew internal plan text.');
    expect(res.status).toBe(201);
    expect(await stored('plan.md')).toMatchObject({ visibility: 'INTERNAL', status: 'PUBLISHED', title: 'Plan', folderId: await folder('design-graphics') });
    expect(await prisma.cdcKnowledgeChunk.count({ where: { document: { sourceFilename: 'plan.md' } } })).toBe(0); // never chunked or embedded
    expect((await json<{ data: Array<{ sourceFilename: string }> }>(await call(null, 'GET', '/'))).data.map((d) => d.sourceFilename)).not.toContain('plan.md');
  });

  it('an explicit PUBLIC choice on a re-upload does make it public (that is the admin\'s decision)', async () => {
    const user = await admin();
    await seed({ file: 'plan.md', text: 'old internal plan', visibility: 'INTERNAL' });
    expect((await upload(user, 'plan.md', '# Plan\n\nNow public.', { visibility: 'PUBLIC' })).status).toBe(201);
    expect(await stored('plan.md')).toMatchObject({ visibility: 'PUBLIC' });
  });
});

describe('library fixes found in review', () => {
  it('the text filter finds documents, not rows: a 3-part upload that mentions the word in one part is listed as a 3-part document', async () => {
    const user = await admin();
    const folderId = await folder('design-graphics');
    await prisma.cdcKnowledgeDocument.createMany({ data: ['intro text', 'all about photoshop layers', 'closing words'].map((content, i) => ({ sourceFilename: 'multi.md', chunkIndex: i, totalChunks: 3, content, folderId })) });
    const { data } = await json<{ data: Array<{ sourceFilename: string; rows: number; totalChars: number; editable: boolean; preview: string }> }>(await call(user, 'GET', '/documents?q=photoshop'));
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ sourceFilename: 'multi.md', rows: 3, editable: false, preview: 'intro text' });
    expect(data[0].totalChars).toBe('intro text'.length + 'all about photoshop layers'.length + 'closing words'.length);
  });

  it('saving one good link does not hide that the OTHER link of the document is dead', async () => {
    const user = await admin();
    const checkedBefore = new Date(Date.now() - 60_000);
    await seed({ file: 'two-links.md', text: 'Figma note', status: 'DRAFT', createdBy: 'CURATOR_AGENT', extra: { toolKey: 'figma', sourceUrl: 'https://help.figma.com/hc/en-us', officialInstallUrl: 'https://www.figma.com/downloads/' } });
    // the install page was found broken at the last freshness check
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: 'two-links.md' }, data: { verifiedAt: new Date(checkedBefore.getTime() - 1000), freshnessCheckedAt: checkedBefore } });
    validateLink.mockImplementation(async (url: string) => (url.includes('/downloads') ? { ok: false, finalUrl: null, status: 404, reason: 'HTTP_ERROR: HTTP 404', checkedAt: new Date() } : { ok: true, finalUrl: url, status: 200, reason: null, checkedAt: new Date() }));
    const res = await call(user, 'PATCH', '/documents', { sourceFilename: 'two-links.md', sourceUrl: 'https://help.figma.com/hc/en-us', status: 'PUBLISHED' });
    expect(res.status).toBe(422);
    expect((await json<{ code: string }>(res)).code).toBe('LINK_BROKEN');
    expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: 'two-links.md', status: 'PUBLISHED' } })).toBe(0);
  });

  it('an install link must belong to the tool it is attached to', async () => {
    const user = await admin();
    await seed({ file: 'tool.md', text: 'Photoshop note' });
    validateLink.mockImplementation(async (url: string) => ({ ok: true, finalUrl: url, status: 200, reason: null, checkedAt: new Date() }));
    const wrong = await call(user, 'PATCH', '/documents', { sourceFilename: 'tool.md', toolKey: 'photoshop', officialInstallUrl: 'https://www.figma.com/downloads/' });
    expect(wrong.status).toBe(422);
    expect((await json<{ code: string }>(wrong)).code).toBe('INSTALL_URL_MISMATCH');
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'tool.md' } })).officialInstallUrl).toBeNull();
    expect((await call(user, 'PATCH', '/documents', { sourceFilename: 'tool.md', toolKey: 'figma', officialInstallUrl: 'https://www.figma.com/downloads/' })).status).toBe(200);
  });

  it('an install link of another vendor already stored on a document is never offered to a student', async () => {
    await seed({ file: 'mismatch.md', text: 'Photoshop note', verified: true, extra: { toolKey: 'photoshop', officialInstallUrl: 'https://www.figma.com/downloads/' } });
    expect((await getKnowledgeIndex()).installUrls.has('photoshop')).toBe(false);
  });

  it('a freshness result for a link that was replaced during the run is not written onto the new link', async () => {
    const user = await admin();
    await seed({ file: 'swap.md', text: 'Swap', extra: { sourceUrl: 'https://docs.python.org/old/' } });
    validateLink.mockImplementation(async (url: string) => {
      await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: 'swap.md' }, data: { sourceUrl: 'https://docs.python.org/new/' } }); // the admin edits it meanwhile
      return { ok: true, finalUrl: url, status: 200, reason: null, checkedAt: new Date() };
    });
    await call(user, 'POST', '/curator/freshness', { force: true });
    const row = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'swap.md' } });
    expect(row.sourceUrl).toBe('https://docs.python.org/new/');
    expect(row.verifiedAt).toBeNull(); // the new link has not been verified yet
  });
});

describe('embedding in sub-batches', () => {
  it('a failure late in a batch keeps the vectors already paid for, and a chunk deleted meanwhile does not fail the others', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await seed({ file: 'long.md', text: 'long design document' });
    const doc = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'long.md' } });
    await prisma.cdcKnowledgeChunk.createMany({ data: Array.from({ length: 40 }, (_, i) => ({ documentId: doc.id, chunkIndex: i, content: `design part ${i}`, embedding: [] as number[], tokenCount: 5 })) });
    embed.mockReset();
    embed.mockImplementationOnce(async (texts: string[]) => texts.map(fakeVector)).mockRejectedValueOnce(new Error('azure down'));
    const result = await embedPendingChunks();
    expect(result).toMatchObject({ embedded: 32, failed: true, remaining: 8, configured: true });
    expect(await prisma.cdcKnowledgeChunk.count({ where: { document: { sourceFilename: 'long.md' }, embedding: { isEmpty: false } } })).toBe(32);

    // a second pass finishes the rest; a chunk that disappears while its text is being embedded is skipped, not an error
    embed.mockReset();
    embed.mockImplementation(async (texts: string[]) => {
      await prisma.cdcKnowledgeChunk.deleteMany({ where: { document: { sourceFilename: 'long.md' }, chunkIndex: 39 } });
      return texts.map(fakeVector);
    });
    const second = await embedPendingChunks();
    expect(second.failed).toBe(false);
    expect(second.remaining).toBe(0);
  });

  it('chunks embedded by another deployment (other vector length) are pending again after the deployment changes', async () => {
    await seed({ file: 'old-model.md', text: 'design text' });
    const doc = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'old-model.md' } });
    await prisma.cdcKnowledgeChunk.create({ data: { documentId: doc.id, chunkIndex: 0, content: 'design text', embedding: [0.1, 0.2], embeddingModel: 'some-older-deployment', tokenCount: 3 } });
    const result = await embedPendingChunks();
    expect(result).toMatchObject({ embedded: 1, remaining: 0 });
    expect((await prisma.cdcKnowledgeChunk.findFirstOrThrow({ where: { documentId: doc.id } })).embedding).toHaveLength(3);
  });
});
