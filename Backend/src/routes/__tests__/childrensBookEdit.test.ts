/**
 * Editing a finished children's book: PUT /:id/content (routes/childrensBookEdit.ts) and the
 * "outdated narration" refresh with its daily cap (audio/status + audio/revision in routes/childrensBook.ts).
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import childrensBookRoutes from '../childrensBook';
import childrensBookEditRoutes from '../childrensBookEdit';
import { errorHandler } from '../../middleware/errorHandler';
import { MAX_NARRATION_REFRESH_PAGES_PER_DAY } from '../../services/childrensBook/bookFinishedEditService';

const mockGenerate = jest.fn();
jest.mock('../../services/childrensBook/bookNarrationProviders', () => ({
  getBookNarrationProvider: () => ({ generatePageNarration: (...args: unknown[]) => mockGenerate(...args) }),
}));
jest.mock('../../services/childrensBook/bookStorageService', () => ({
  ...jest.requireActual('../../services/childrensBook/bookStorageService'),
  storeBookAsset: jest.fn(async () => undefined),
}));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let requestNumber = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/childrens-books', childrensBookRoutes);
  app.use('/api/childrens-books', childrensBookEditRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

beforeEach(() => {
  mockGenerate.mockReset();
  mockGenerate.mockImplementation(async (input: { bookProjectId: string; pageNumber: number; revisionVersion?: number; language: string }) => ({
    buffer: Buffer.from('mp3'),
    mimeType: 'audio/mpeg',
    storageKey: `books/${input.bookProjectId}/narration/p${input.pageNumber}-${input.revisionVersion ?? 0}.mp3`,
    language: input.language,
    artifactKey: `${input.bookProjectId}:page:${input.pageNumber}:${input.revisionVersion ?? 0}`,
  }));
});

async function request(path: string, user?: User, method = 'GET', body?: unknown) {
  const token = user && jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': `198.18.11.${++requestNumber}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

// A finished 5-page book. Pictures are not needed for text edits, so the
// status is set directly instead of running the (mocked) drawing pipeline.
async function createFinishedBook(user: User, opts: { audio?: boolean; pdfStatus?: 'NONE' | 'CURRENT' | 'GENERATING' } = {}) {
  const createRes = await request('/api/childrens-books', user, 'POST', {
    language: 'EN',
    title: 'Old Title',
    character: { name: 'Mimi', age: 5, dedication: 'For Mimi' },
    pageCount: 5,
  });
  const { data: book } = (await createRes.json()) as { data: { id: string } };
  await request(`/api/childrens-books/${book.id}/story-plan`, user, 'POST');
  await prisma.bookPage.updateMany({ where: { bookProjectId: book.id }, data: { storyText: 'Once upon a time.' } });
  await prisma.bookProject.update({
    where: { id: book.id },
    data: { status: 'FINAL_READY', pdfStatus: opts.pdfStatus ?? 'CURRENT', audioAddOnPurchased: !!opts.audio },
  });
  return book.id;
}

const content = (bookId: string) => `/api/childrens-books/${bookId}/content`;

describe("Children's Book — editing a finished book", () => {
  it('rejects unauthenticated requests and hides the book from other users', async () => {
    const owner = await createUser();
    const bookId = await createFinishedBook(owner);
    expect((await request(content(bookId), undefined, 'PUT', { title: 'X' })).status).toBe(401);
    expect((await request(content(bookId), await createUser(), 'PUT', { title: 'X' })).status).toBe(404);
    const book = await prisma.bookProject.findUnique({ where: { id: bookId } });
    expect(book!.title).toBe('Old Title');
  });

  it('refuses an invalid body', async () => {
    const user = await createUser();
    const bookId = await createFinishedBook(user);
    expect((await request(content(bookId), user, 'PUT', {})).status).toBe(400);
    expect((await request(content(bookId), user, 'PUT', { title: '' })).status).toBe(400);
    expect((await request(content(bookId), user, 'PUT', { title: 'a\nb' })).status).toBe(400);
    expect((await request(content(bookId), user, 'PUT', { priceGel: 0 })).status).toBe(400);
    expect((await request(content(bookId), user, 'PUT', { pages: [{ pageNumber: 9, storyText: 'x' }] })).status).toBe(400);
    expect((await request(content(bookId), user, 'PUT', { pages: [{ pageNumber: 1, storyText: '   ' }] })).status).toBe(400);
  });

  it('saves title, dedication, introduction and page text, keeps the pictures, and marks the PDF outdated', async () => {
    const user = await createUser();
    const bookId = await createFinishedBook(user);
    const before = await prisma.bookPage.findMany({ where: { bookProjectId: bookId }, orderBy: { pageNumber: 'asc' } });

    const res = await request(content(bookId), user, 'PUT', {
      title: 'New Title',
      dedication: 'For grandma',
      blurb: 'A short introduction.',
      pages: [{ pageNumber: 2, storyText: 'Mimi found a red kite.' }, { pageNumber: 3, storyText: 'Once upon a time.' }],
    });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as any;
    expect(data.title).toBe('New Title');
    expect(data.status).toBe('FINAL_READY');
    expect(data.pdfStatus).toBe('STALE');
    expect(data.characterConfig.dedication).toBe('For grandma');
    expect(data.characterConfig.name).toBe('Mimi');
    expect(data.storyPlan.extras.blurb).toBe('A short introduction.');
    expect(data.pages.find((p: any) => p.pageNumber === 2).storyText).toBe('Mimi found a red kite.');
    expect(data.storyPlan.pages.find((p: any) => p.pageNumber === 2).storyText).toBe('Mimi found a red kite.');
    // Page 3 was sent unchanged, so only page 2 counts as edited.
    expect(Object.keys(data.storyPlan.extras.textEditedAt)).toEqual(['2']);
    expect(typeof data.storyPlan.extras.contentEditedAt).toBe('string');

    const after = await prisma.bookPage.findMany({ where: { bookProjectId: bookId }, orderBy: { pageNumber: 'asc' } });
    expect(after.map((p) => p.acceptedEventId)).toEqual(before.map((p) => p.acceptedEventId));

    // The book reloads with the edit (persisted, not just echoed).
    const reloaded = (await (await request(`/api/childrens-books/${bookId}`, user)).json()) as any;
    expect(reloaded.data.title).toBe('New Title');
  });

  it('removes the dedication with an empty value and leaves an unchanged edit as a no-op', async () => {
    const user = await createUser();
    const bookId = await createFinishedBook(user);
    const res = await request(content(bookId), user, 'PUT', { dedication: '' });
    expect(((await res.json()) as any).data.characterConfig.dedication).toBeNull();

    await prisma.bookProject.update({ where: { id: bookId }, data: { pdfStatus: 'CURRENT' } });
    const same = await request(content(bookId), user, 'PUT', { title: 'Old Title', pages: [{ pageNumber: 1, storyText: 'Once upon a time.' }] });
    expect(((await same.json()) as any).data.pdfStatus).toBe('CURRENT');
  });

  it('waits while a PDF is being created and refuses books that are not finished', async () => {
    const user = await createUser();
    const generating = await createFinishedBook(user, { pdfStatus: 'GENERATING' });
    const busy = await request(content(generating), user, 'PUT', { title: 'New' });
    expect(busy.status).toBe(409);
    expect(((await busy.json()) as any).code).toBe('PDF_GENERATING');

    const revising = await createFinishedBook(user);
    await prisma.bookProject.update({ where: { id: revising }, data: { status: 'REVISION_GENERATING' } });
    expect((await request(content(revising), user, 'PUT', { title: 'New' })).status).toBe(400);
  });
});

describe("Children's Book — narration after a text edit", () => {
  it('lists edited pages as outdated and refreshes only those, for free', async () => {
    const user = await createUser();
    const bookId = await createFinishedBook(user, { audio: true });
    expect((await request(`/api/childrens-books/${bookId}/audio/generate`, user, 'POST')).status).toBe(201);
    expect(mockGenerate).toHaveBeenCalledTimes(5);

    await request(content(bookId), user, 'PUT', { pages: [{ pageNumber: 4, storyText: 'A new ending.' }] });
    const status = (await (await request(`/api/childrens-books/${bookId}/audio/status`, user)).json()) as any;
    expect(status.data.stalePages).toEqual([4]);

    mockGenerate.mockClear();
    const refresh = await request(`/api/childrens-books/${bookId}/audio/revision`, user, 'POST', { onlyEdited: true });
    expect(refresh.status).toBe(201);
    expect(mockGenerate).toHaveBeenCalledTimes(1);
    expect((mockGenerate.mock.calls[0][0] as any).text).toBe('A new ending.');

    const after = (await (await request(`/api/childrens-books/${bookId}/audio/status`, user)).json()) as any;
    expect(after.data.stalePages).toEqual([]);
  });

  it('caps re-narration per book per day', async () => {
    const user = await createUser();
    const bookId = await createFinishedBook(user, { audio: true });
    await request(`/api/childrens-books/${bookId}/audio/generate`, user, 'POST');
    const today = new Date().toISOString().slice(0, 10);
    const book = await prisma.bookProject.findUnique({ where: { id: bookId } });
    const plan = book!.storyPlan as any;
    await prisma.bookProject.update({
      where: { id: bookId },
      data: { storyPlan: { ...plan, extras: { ...(plan.extras ?? {}), narrationRefresh: { day: today, pages: MAX_NARRATION_REFRESH_PAGES_PER_DAY - 1 } } } },
    });
    mockGenerate.mockClear();
    const res = await request(`/api/childrens-books/${bookId}/audio/revision`, user, 'POST');
    expect(res.status).toBe(429);
    expect(((await res.json()) as any).code).toBe('NARRATION_REFRESH_LIMIT');
    expect(mockGenerate).not.toHaveBeenCalled();
    // One page still fits under the cap.
    expect((await request(`/api/childrens-books/${bookId}/audio/revision`, user, 'POST', { pageNumber: 1 })).status).toBe(201);
  });
});
