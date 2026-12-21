// eslint-disable-next-line @typescript-eslint/no-explicit-any
const readJson = (r: { json: () => Promise<unknown> }): Promise<any> => r.json();
/**
 * /api/courses/:courseId/knowledge-sources* and /generate-course: admin only, validated input (generationMode, knowledgeSourceIds /
 * folderIds, previewId only for full_course), service errors passed through with their code, the build audited.
 * The service (services/courseRagGeneration) is mocked; its own behaviour is tested in its __tests__ folder.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';

jest.mock('../../lib/prisma', () => ({ prisma: { user: { findUnique: jest.fn() } } }));
jest.mock('../../services/account/auditLogService', () => ({ logAdminAction: jest.fn(async () => undefined) }));
jest.mock('../../services/courseRagGeneration', () => {
  class CourseRagError extends Error { constructor(public status: number, message: string, public code: string) { super(message); } }
  const course = { id: 'course-1', title: 'Figma', description: 'Frames', status: 'DRAFT' };
  return {
    CourseRagError,
    loadCourseForGeneration: jest.fn(async (id: string) => {
      if (id === 'missing') throw new CourseRagError(404, 'Course not found.', 'COURSE_NOT_FOUND');
      return course;
    }),
    listCourseKnowledgeSources: jest.fn(async () => ({ folders: [], documents: [], unverifiedCount: 0 })),
    autoMatchSources: jest.fn(async () => ({ knowledgeSourceIds: ['figma.md'], folderIds: [], matches: [], mode: 'keyword' })),
    checkSelection: jest.fn(async () => ({ documents: 1, chunks: 2, matchedChunks: 2, skippedUnverified: 0, glossarySets: 0, coverage: 1, warnings: [] })),
    generateCourseFromKnowledge: jest.fn(),
    lessonSourceStatus: jest.fn(async (id: string) => {
      if (id === 'missing') throw new CourseRagError(404, 'Lesson not found.', 'LESSON_NOT_FOUND');
      return [{ sourceKey: 'figma.md', documentId: 'd1', state: 'pending_replacement', servedBy: 'figma.md~v1' }];
    }),
  };
});

import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import * as service from '../../services/courseRagGeneration';
import { logAdminAction } from '../../services/account/auditLogService';
import router from '../courses/ragGenerationAdmin';

const db = prisma as unknown as { user: { findUnique: jest.Mock } };
const generate = service.generateCourseFromKnowledge as jest.Mock;
const token = jwt.sign({ userId: 'admin', email: 'admin@example.test', role: 'SuperAdmin' }, JWT_SECRET);
const FOLDER = '7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5a01';
const PREVIEW = '1b2c3d4e-5f60-4a1b-9c2d-3e4f5a6b7c8d';
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/courses', router);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/courses`;
});
afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
beforeEach(() => {
  jest.clearAllMocks();
  db.user.findUnique.mockResolvedValue({ adminRole: 'SUPER_ADMIN', isBanned: false, deletionRequestedAt: null });
});

const call = (path: string, method = 'GET', body?: unknown, authenticated = true) =>
  fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(authenticated ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });

const syllabus = { previewId: PREVIEW, mode: 'ai', sources: [{ id: 'S1' }], sections: [] };

test('signed-out callers get 401, non-admins 403, and the service is never reached', async () => {
  expect((await call('/course-1/knowledge-sources', 'GET', undefined, false)).status).toBe(401);
  expect((await call('/course-1/generate-course', 'POST', { generationMode: 'syllabus_only', folderIds: [FOLDER] }, false)).status).toBe(401);
  db.user.findUnique.mockResolvedValue({ adminRole: null, isBanned: false, deletionRequestedAt: null });
  expect((await call('/course-1/generate-course', 'POST', { generationMode: 'syllabus_only', folderIds: [FOLDER] })).status).toBe(403);
  expect((await call('/course-1/knowledge-sources/check', 'POST', { folderIds: [FOLDER] })).status).toBe(403);
  expect(generate).not.toHaveBeenCalled();
  expect(service.checkSelection).not.toHaveBeenCalled();
});

test('picker, auto-match and check answer for an existing course; an unknown course is a 404', async () => {
  expect((await call('/course-1/knowledge-sources')).status).toBe(200);
  const auto = await call('/course-1/knowledge-sources/auto-match');
  expect((await readJson(auto)).data.knowledgeSourceIds).toEqual(['figma.md']);
  const check = await call('/course-1/knowledge-sources/check', 'POST', { knowledgeSourceIds: ['figma.md'], language: 'en' });
  expect(check.status).toBe(200);
  expect(service.checkSelection).toHaveBeenCalledWith(expect.objectContaining({ id: 'course-1' }), expect.objectContaining({ knowledgeSourceIds: ['figma.md'], folderIds: [] }), 'en');
  const missing = await call('/missing/knowledge-sources');
  expect(missing.status).toBe(404);
  expect((await readJson(missing)).code).toBe('COURSE_NOT_FOUND');
});

test('the state of a lesson\'s documents: admins only, pending replacement told apart from removed, unknown lesson 404', async () => {
  const ok = await call('/lessons/l1/knowledge-status');
  expect(ok.status).toBe(200);
  expect((await readJson(ok)).data[0].state).toBe('pending_replacement');
  expect((await call('/lessons/missing/knowledge-status')).status).toBe(404);
  expect((await call('/lessons/l1/knowledge-status', 'GET', undefined, false)).status).toBe(401);
  db.user.findUnique.mockResolvedValue({ adminRole: null, isBanned: false, deletionRequestedAt: null });
  expect((await call('/lessons/l1/knowledge-status')).status).toBe(403);
});

test('invalid bodies are 400: no mode, no sources, a non-uuid folder, a bad lesson count, a preview id with syllabus_only', async () => {
  for (const body of [
    { folderIds: [FOLDER] },
    { generationMode: 'everything', folderIds: [FOLDER] },
    { generationMode: 'syllabus_only' },
    { generationMode: 'syllabus_only', folderIds: ['not-a-uuid'] },
    { generationMode: 'syllabus_only', folderIds: [FOLDER], lessonCount: 99 },
    { generationMode: 'syllabus_only', folderIds: [FOLDER], language: 'de' },
    { generationMode: 'syllabus_only', previewId: PREVIEW },
  ]) {
    expect((await call('/course-1/generate-course', 'POST', body)).status).toBe(400);
  }
  expect((await call('/course-1/knowledge-sources/check', 'POST', { folderIds: ['x'] })).status).toBe(400);
  expect(generate).not.toHaveBeenCalled();
});

test('syllabus_only: 200 with the preview, defaults applied, nothing audited', async () => {
  generate.mockResolvedValue({ generationMode: 'syllabus_only', syllabus });
  const res = await call('/course-1/generate-course', 'POST', { generationMode: 'syllabus_only', knowledgeSourceIds: ['figma.md'] });
  expect(res.status).toBe(200);
  expect((await readJson(res)).data.syllabus.previewId).toBe(PREVIEW);
  expect(generate).toHaveBeenCalledWith('course-1', { generationMode: 'syllabus_only', folderIds: [], knowledgeSourceIds: ['figma.md'], language: 'ka', lessonCount: 10 });
  expect(logAdminAction).not.toHaveBeenCalled();
});

test('full_course from a preview: 201 and an audit entry with the counts', async () => {
  generate.mockResolvedValue({ generationMode: 'full_course', syllabus, build: { sectionsCreated: 2, lessonsCreated: 6, sectionIds: ['s1', 's2'] } });
  const res = await call('/course-1/generate-course', 'POST', { generationMode: 'full_course', previewId: PREVIEW });
  expect(res.status).toBe(201);
  expect(logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'COURSE_RAG_BUILD', targetId: 'course-1', performedById: 'admin', metadata: expect.objectContaining({ sections: 2, lessons: 6 }) }));
});

test('service errors keep their status and code (no-match fallback, published course)', async () => {
  generate.mockRejectedValueOnce(new service.CourseRagError(422, 'None of the picked sources holds verified material.', 'NO_MATCHING_SOURCES'));
  const none = await call('/course-1/generate-course', 'POST', { generationMode: 'syllabus_only', folderIds: [FOLDER] });
  expect(none.status).toBe(422);
  expect((await readJson(none)).code).toBe('NO_MATCHING_SOURCES');

  generate.mockRejectedValueOnce(new service.CourseRagError(409, 'The course is published.', 'COURSE_PUBLISHED'));
  const live = await call('/course-1/generate-course', 'POST', { generationMode: 'full_course', folderIds: [FOLDER] });
  expect(live.status).toBe(409);
  expect((await readJson(live)).code).toBe('COURSE_PUBLISHED');
});
