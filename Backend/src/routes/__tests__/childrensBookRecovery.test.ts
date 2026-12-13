import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { PDFDocument } from 'pdf-lib';
import { readExtras, BOOK_PDF_LAYOUT_VERSION } from '../../services/childrensBook/bookExtrasService';
import childrensBookRoutes from '../childrensBook';
import { errorHandler } from '../../middleware/errorHandler';
import {
  bookGenerationTiming,
  recoverStalledBooks,
  startFinalGeneration,
  waitForFinalGeneration,
} from '../../services/childrensBook/bookFinalGenerationService';

// Every image call goes through this mock: by default it returns the real
// mock-mode placeholder, and a test queues failures in front of it.
const queuedFailures: string[] = [];
const imageCalls: string[] = [];
const queuedReviews: Array<{ status: 'PASS' | 'FAIL'; mocked: boolean; reviewUnavailable: boolean; notes: string }> = [];
jest.mock('../../services/childrensBook/bookSceneQaService', () => {
  const actual = jest.requireActual('../../services/childrensBook/bookSceneQaService');
  return { ...actual, reviewBookScene: jest.fn(async (input) => queuedReviews.shift() ?? actual.reviewBookScene(input)) };
});
jest.mock('../../services/childrensBook/bookImageGenerationService', () => {
  const actual = jest.requireActual('../../services/childrensBook/bookImageGenerationService');
  return {
    ...actual,
    generateBookImage: jest.fn(async (params: { prompt: string }) => {
      imageCalls.push(params.prompt);
      const failure = queuedFailures.shift();
      if (failure) {
        return { success: false, deployment: 'test', latencyMs: 1, requestId: null, httpStatus: 429, errorClassification: failure, safeErrorMessage: failure };
      }
      return actual.generateBookImage(params);
    }),
  };
});

const narrationCalls: number[] = [];
jest.mock('../../services/childrensBook/bookNarrationProviders', () => ({
  getBookNarrationProvider: () => ({
    generatePageNarration: async (input: { bookProjectId: string; pageNumber: number; revisionVersion?: number; language: string }) => {
      narrationCalls.push(input.pageNumber);
      return {
        buffer: Buffer.from('mp3'),
        mimeType: 'audio/mpeg',
        storageKey: `books/${input.bookProjectId}/narration/p${input.pageNumber}.mp3`,
        language: input.language,
        artifactKey: `${input.bookProjectId}:page:${input.pageNumber}:0`,
      };
    },
  }),
}));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let baseUrl: string;
let requestNumber = 0;
const sleeps: number[] = [];
const originalSleep = bookGenerationTiming.sleep;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/childrens-books', childrensBookRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  bookGenerationTiming.sleep = async (ms: number) => {
    sleeps.push(ms);
  };
});

afterAll(async () => {
  bookGenerationTiming.sleep = originalSleep;
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  await prisma.$disconnect();
});

// A slow CI runner needs more than the 20 s default for a book generated end to end plus a recovery sweep.
jest.setTimeout(60_000);

beforeEach(async () => {
  // recoverStalledBooks() sweeps EVERY failed book in the DB. Books that earlier tests left FAILED on purpose (missing text,
  // exhausted budget, ...) would be re-processed by each later sweep: slow, and their calls pollute the counters below.
  // Taking their character bible away makes the sweep skip them; each test creates its own fresh book after this hook.
  await prisma.bookProject.updateMany({ where: { status: 'FAILED' }, data: { characterBible: Prisma.DbNull } });
  queuedFailures.length = 0;
  imageCalls.length = 0;
  narrationCalls.length = 0;
  sleeps.length = 0;
  queuedReviews.length = 0;
});

async function request(path: string, user: User, method = 'GET', body?: unknown) {
  const token = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.11.${++requestNumber}`, Authorization: `Bearer ${token}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function createPaidBook(user: User, opts: { audio?: boolean } = {}) {
  const createRes = await request('/api/childrens-books', user, 'POST', {
    language: 'EN',
    title: 'Recovery Adventure',
    character: { name: 'Mimi', age: 5, traits: ['brave'] },
    pageCount: 5,
    audioAddOnPurchased: !!opts.audio,
  });
  const { data: book } = (await createRes.json()) as { data: { id: string } };
  await request(`/api/childrens-books/${book.id}/story-plan`, user, 'POST');
  await request(`/api/childrens-books/${book.id}/story-text/approve`, user, 'POST');
  await request(`/api/childrens-books/${book.id}/character-preview`, user, 'POST');
  await request(`/api/childrens-books/${book.id}/character-approval`, user, 'POST');
  await prisma.bookProject.update({ where: { id: book.id }, data: { status: 'PAYMENT_PENDING' } });
  await prisma.bookProject.update({ where: { id: book.id }, data: { status: 'PAID' } });
  imageCalls.length = 0;
  return book.id;
}

describe("Children's Book — final generation recovers on its own", () => {
  it('retries a rate-limited page with a back-off and finishes the book (PDF included) without any click', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    queuedFailures.push('QUOTA_OR_RATE_LIMIT', 'QUOTA_OR_RATE_LIMIT');

    expect(await startFinalGeneration(bookId)).toBe('STARTED');
    await waitForFinalGeneration(bookId);

    const book = await prisma.bookProject.findUnique({ where: { id: bookId } });
    expect(book!.status).toBe('COMPLETED');
    expect(book!.pdfStatus).toBe('CURRENT');
    expect(sleeps).toEqual([30_000, 60_000]);
    expect(imageCalls).toHaveLength(5 + 2);
  });

  it('a page that fails a whole round is retried in an automatic second round while the book stays generating', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    queuedFailures.push('AZURE_SERVICE', 'AZURE_SERVICE', 'AZURE_SERVICE');

    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);

    const book = await prisma.bookProject.findUnique({ where: { id: bookId } });
    expect(book!.status).toBe('COMPLETED');
    expect(sleeps).toContain(60_000); // the pause before round 2
  });

  it('a content-filter refusal is retried with a softened prompt', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    queuedFailures.push('CONTENT_FILTER', 'CONTENT_FILTER');
    const firstPage = await prisma.bookPage.findFirstOrThrow({ where: { bookProjectId: bookId }, orderBy: { pageNumber: 'asc' } });

    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);

    expect(imageCalls[0]).not.toContain('family-friendly');
    expect(imageCalls[1]).toContain('family-friendly');
    expect(imageCalls[2]).toContain(firstPage.storyText);
    expect((await prisma.bookProject.findUnique({ where: { id: bookId } }))!.status).toBe('COMPLETED');
  });

  it('repairs a mismatched animal using the reviewer feedback and the unchanged approved page text', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    const page = await prisma.bookPage.findFirstOrThrow({ where: { bookProjectId: bookId }, orderBy: { pageNumber: 'asc' } });
    const approvedText = 'Mimi meets a bear in the forest.';
    await prisma.bookPage.update({ where: { id: page.id }, data: { storyText: approvedText } });
    queuedReviews.push({ status: 'FAIL', mocked: true, reviewUnavailable: false, notes: 'Replace the rabbit with a bear in the forest.' });

    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);

    expect(imageCalls[1]).toContain('Replace the rabbit with a bear');
    expect(imageCalls[0]).toContain(approvedText);
    expect(imageCalls[1]).toContain(approvedText);
    const events = await prisma.bookGenerationEvent.findMany({ where: { bookProjectId: bookId, operationType: 'FINAL_PAGE', pageNumber: page.pageNumber }, orderBy: { attemptNumber: 'asc' } });
    expect(events.map((event) => event.success)).toEqual([false, true]);
    const accepted = await prisma.bookPage.findUniqueOrThrow({ where: { id: page.id } });
    expect(accepted.acceptedEventId).toBe(events[1].id);
    expect(accepted.storyText).toBe(approvedText);
  });

  it('re-asks an unavailable reviewer about the same picture instead of paying for a new one', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    queuedReviews.push({ status: 'FAIL', mocked: false, reviewUnavailable: true, notes: 'Scene review unavailable.' });
    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);
    const firstPage = await prisma.bookPage.findFirstOrThrow({ where: { bookProjectId: bookId }, orderBy: { pageNumber: 'asc' } });
    expect(firstPage.attemptCount).toBe(1);
    expect((await prisma.bookProject.findUnique({ where: { id: bookId } }))!.status).toBe('COMPLETED');
  });

  it('stops on an unavailable reviewer without accepting artwork or finishing the PDF', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    // The reviewer is asked about the same picture three times before it counts as unavailable.
    for (let i = 0; i < 3; i += 1) queuedReviews.push({ status: 'FAIL', mocked: false, reviewUnavailable: true, notes: 'Scene review unavailable.' });
    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);
    expect(imageCalls).toHaveLength(1);
    const book = await prisma.bookProject.findUniqueOrThrow({ where: { id: bookId } });
    expect(book.status).toBe('FAILED');
    expect(book.pdfStatus).not.toBe('CURRENT');
    expect(await prisma.bookPage.count({ where: { bookProjectId: bookId, acceptedEventId: { not: null } } })).toBe(0);
  });

  it('carries scene corrections into the next automatic retry round', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    queuedReviews.push(...Array.from({ length: 3 }, () => ({ status: 'FAIL' as const, mocked: true, reviewUnavailable: false, notes: 'The forest needs the approved bear.' })));
    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);
    // Three failed images for page 1, then pages 2-5, then page 1 again.
    expect(imageCalls[7]).toContain('The forest needs the approved bear.');
    expect((await prisma.bookProject.findUniqueOrThrow({ where: { id: bookId } })).status).toBe('COMPLETED');
  });

  it('does not spend image calls when an approved project has missing page text', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    const page = await prisma.bookPage.findFirstOrThrow({ where: { bookProjectId: bookId } });
    await prisma.bookPage.update({ where: { id: page.id }, data: { storyText: null } });
    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);
    expect(imageCalls).toHaveLength(0);
    expect((await prisma.bookProject.findUniqueOrThrow({ where: { id: bookId } })).status).toBe('FAILED');
  });

  it('does not draw paid pages without explicit text approval', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    const book = await prisma.bookProject.findUniqueOrThrow({ where: { id: bookId } });
    await prisma.bookProject.update({ where: { id: bookId }, data: { storyPlan: { ...(book.storyPlan as any), textApprovedAt: null } } });
    expect(await startFinalGeneration(bookId)).toBe('NOT_ELIGIBLE');
    expect(imageCalls).toHaveLength(0);
  });

  it('keeps the accepted illustration and free revision when a replacement fails scene review', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);
    const page = await prisma.bookPage.findFirstOrThrow({ where: { bookProjectId: bookId }, orderBy: { pageNumber: 'asc' } });
    queuedReviews.push({ status: 'FAIL', mocked: true, reviewUnavailable: false, notes: 'The animal does not match.' });
    const response = await request(`/api/childrens-books/${bookId}/revision`, user, 'POST', { pageNumber: page.pageNumber });
    expect(response.status).toBe(200);
    expect((await response.json() as any).qa).toBe('FAIL');
    expect((await prisma.bookProject.findUniqueOrThrow({ where: { id: bookId } })).revisionUsed).toBe(false);
    expect((await prisma.bookPage.findUniqueOrThrow({ where: { id: page.id } })).acceptedEventId).toBe(page.acceptedEventId);
  });

  it('a configuration error stops at once (no paid retries) and the book waits for the recovery sweep', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    queuedFailures.push('AUTHENTICATION_OR_ACCESS');

    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);

    expect(imageCalls).toHaveLength(1);
    const failed = await prisma.bookProject.findUnique({ where: { id: bookId } });
    expect(failed!.status).toBe('FAILED');

    // Once the problem is gone the sweep restarts it, no click needed.
    const sweep = await recoverStalledBooks();
    expect(sweep.restarted).toBeGreaterThanOrEqual(1);
    await waitForFinalGeneration(bookId);
    expect((await prisma.bookProject.findUnique({ where: { id: bookId } }))!.status).toBe('COMPLETED');
  });

  it('never exceeds the per-book attempt budget, and the sweep leaves an exhausted book alone', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user);
    queuedFailures.push(...Array(200).fill('AZURE_SERVICE'));

    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);

    const events = await prisma.bookGenerationEvent.count({ where: { bookProjectId: bookId, operationType: 'FINAL_PAGE' } });
    expect(events).toBe(5 * 4);
    expect((await prisma.bookProject.findUnique({ where: { id: bookId } }))!.status).toBe('FAILED');

    imageCalls.length = 0;
    await recoverStalledBooks();
    await waitForFinalGeneration(bookId);
    expect(imageCalls).toHaveLength(0);
    queuedFailures.length = 0;
  });

  it('narrates every page automatically when the audio add-on was bought', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user, { audio: true });

    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);

    const ready = await prisma.bookNarrationArtifact.count({ where: { bookProjectId: bookId, status: 'READY' } });
    expect(ready).toBe(5);
    expect(narrationCalls.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('the sweep finishes an older ready book that never got its PDF or narration', async () => {
    const user = await createUser();
    const bookId = await createPaidBook(user, { audio: true });
    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);
    // Simulate a book finished before automatic finishing existed.
    await prisma.bookNarrationArtifact.deleteMany({ where: { bookProjectId: bookId } });
    await prisma.bookProject.update({ where: { id: bookId }, data: { status: 'FINAL_READY', pdfStatus: 'NONE', finalPdfBlobRef: null } });
    narrationCalls.length = 0;

    await recoverStalledBooks();

    const book = await prisma.bookProject.findUnique({ where: { id: bookId } });
    expect(book!.status).toBe('COMPLETED');
    expect(book!.pdfStatus).toBe('CURRENT');
    expect(narrationCalls).toHaveLength(5);
  });
});

describe("Children's Book — style picker samples", () => {
  it('draws a style sample once, then serves it from storage without another image call', async () => {
    const first = await fetch(`${baseUrl}/api/childrens-books/style-samples/CARTOON`);
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toContain('image/webp');
    const callsAfterFirst = imageCalls.length;
    expect(callsAfterFirst).toBeLessThanOrEqual(1);

    const second = await fetch(`${baseUrl}/api/childrens-books/style-samples/CARTOON`);
    expect(second.status).toBe(200);
    expect(imageCalls.length).toBe(callsAfterFirst);
  });

  it('404s an unknown style without any image call', async () => {
    const res = await fetch(`${baseUrl}/api/childrens-books/style-samples/NOPE`);
    expect(res.status).toBe(404);
    expect(imageCalls).toHaveLength(0);
  });
});

describe("Children's Book — real-book extras: introduction, share link, audiobook", () => {
  async function finishedBook(audio: boolean) {
    const user = await createUser();
    const bookId = await createPaidBook(user, { audio });
    await startFinalGeneration(bookId);
    await waitForFinalGeneration(bookId);
    return { user, bookId };
  }

  it('a finished book gets an introduction, a share token and a cover/title/back-cover PDF', async () => {
    const { user, bookId } = await finishedBook(true);
    const book = await prisma.bookProject.findUnique({ where: { id: bookId } });
    const extras = readExtras(book!.storyPlan);
    expect(extras.blurb).toContain('Mimi');
    expect(extras.shareToken).toMatch(/^[A-Za-z0-9_-]{20,40}$/);
    expect(extras.pdfLayout).toBe(BOOK_PDF_LAYOUT_VERSION);
    // Mock mode never bills a cover picture: page 1's picture is the cover.
    expect(extras.coverKey).toBeUndefined();

    const pdfRes = await request(`/api/childrens-books/${bookId}/pdf/download`, user);
    const pdf = await PDFDocument.load(Buffer.from(await pdfRes.arrayBuffer()));
    expect(pdf.getPageCount()).toBe(5 + 3);
    expect(pdfRes.headers.get('content-disposition')).toContain("filename*=UTF-8''");

    const cover = await request(`/api/childrens-books/${bookId}/cover/image`, user);
    expect(cover.status).toBe(200);
  });

  it('the public page reads and plays the book by its token, and the parent can switch it off', async () => {
    const { user, bookId } = await finishedBook(true);
    const token = readExtras((await prisma.bookProject.findUnique({ where: { id: bookId } }))!.storyPlan).shareToken!;

    const shared = await fetch(`${baseUrl}/api/childrens-books/shared/${token}`);
    expect(shared.status).toBe(200);
    expect(shared.headers.get('x-robots-tag')).toContain('noindex');
    const { data } = (await shared.json()) as { data: any };
    expect(data.title).toBe('Recovery Adventure');
    expect(data.pages).toHaveLength(5);
    expect(data.pages.every((p: any) => p.hasImage && p.hasAudio)).toBe(true);
    expect(data.fullStoryAudio).toBe(true);
    expect(data).not.toHaveProperty('userId');

    expect((await fetch(`${baseUrl}/api/childrens-books/shared/${token}/cover`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/childrens-books/shared/${token}/page/3/image`)).status).toBe(200);
    const pageAudio = await fetch(`${baseUrl}/api/childrens-books/shared/${token}/audio/page/2`);
    expect(pageAudio.headers.get('content-type')).toContain('audio/mpeg');
    const full = await fetch(`${baseUrl}/api/childrens-books/shared/${token}/audio/full-story.mp3`);
    expect(full.status).toBe(200);
    expect(Buffer.from(await full.arrayBuffer()).toString()).toBe('mp3'.repeat(5));

    expect((await fetch(`${baseUrl}/api/childrens-books/shared/not-a-real-token-at-all-xx`)).status).toBe(404);
    const stranger = await request(`/api/childrens-books/${bookId}/share`, await createUser(), 'POST', { enabled: false });
    expect(stranger.status).toBe(404);

    const versionBefore = (await prisma.bookProject.findUnique({ where: { id: bookId } }))!.pdfVersion;
    const off = await request(`/api/childrens-books/${bookId}/share`, user, 'POST', { enabled: false });
    expect(off.status).toBe(200);
    expect(((await off.json()) as any).data).toEqual({ shareEnabled: false, shareToken: null });
    expect((await fetch(`${baseUrl}/api/childrens-books/shared/${token}`)).status).toBe(404);
    const afterOff = await prisma.bookProject.findUnique({ where: { id: bookId } });
    expect(afterOff!.pdfVersion).toBe(versionBefore + 1); // QR code removed from the PDF
    expect(afterOff!.pdfStatus).toBe('CURRENT');

    const on = await request(`/api/childrens-books/${bookId}/share`, user, 'POST', { enabled: true });
    const onBody = (await on.json()) as any;
    expect(onBody.data.shareEnabled).toBe(true);
    expect(onBody.data.shareToken).not.toBe(token); // the old link stays dead
    expect((await fetch(`${baseUrl}/api/childrens-books/shared/${onBody.data.shareToken}`)).status).toBe(200);
  });

  it('downloads the whole story as one mp3 for the owner only', async () => {
    const { user, bookId } = await finishedBook(true);
    const res = await request(`/api/childrens-books/${bookId}/audio/full-story.mp3`, user);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('audio/mpeg');
    expect(res.headers.get('content-disposition')).toContain('.mp3');
    expect((await request(`/api/childrens-books/${bookId}/audio/full-story.mp3`, await createUser())).status).toBe(404);

    const silent = await finishedBook(false);
    expect((await request(`/api/childrens-books/${silent.bookId}/audio/full-story.mp3`, silent.user)).status).toBe(404);
  });

  it('the sweep rebuilds a PDF stored in the old layout once, without drawing any picture', async () => {
    const { bookId } = await finishedBook(false);
    const book = await prisma.bookProject.findUnique({ where: { id: bookId } });
    const { pdfLayout: _old, ...plan } = book!.storyPlan as any;
    await prisma.bookProject.update({ where: { id: bookId }, data: { storyPlan: plan } });
    imageCalls.length = 0;

    await recoverStalledBooks();
    const rebuilt = await prisma.bookProject.findUnique({ where: { id: bookId } });
    expect(rebuilt!.pdfVersion).toBe(book!.pdfVersion + 1);
    expect(rebuilt!.pdfStatus).toBe('CURRENT');
    expect(readExtras(rebuilt!.storyPlan).pdfLayout).toBe(BOOK_PDF_LAYOUT_VERSION);
    expect(imageCalls).toHaveLength(0);

    await recoverStalledBooks();
    expect((await prisma.bookProject.findUnique({ where: { id: bookId } }))!.pdfVersion).toBe(rebuilt!.pdfVersion);
  });
});
