/** /api/admin/ready-courses: admin only, validated input, thin calls into services/readyCourseAgent. */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';

jest.mock('../../lib/prisma', () => ({ prisma: { user: { findUnique: jest.fn() }, cdcKnowledgeDocument: { findMany: jest.fn() } } }));
jest.mock('../../services/account/auditLogService', () => ({ logAdminAction: jest.fn() }));
jest.mock('../../services/knowledgeBase', () => ({ listFolders: jest.fn(async () => []) }));
jest.mock('../../services/readyCourseAgent', () => {
  class ReadyCourseError extends Error { constructor(public status: number, message: string, public code?: string) { super(message); } }
  return {
    ReadyCourseError,
    isVerifiedStatus: (s: string) => s === 'PUBLISHED',
    createReadyCourse: jest.fn(async () => ({ courseId: 'c1' })),
    listCoursesByKind: jest.fn(async () => []),
    publishReadyCourse: jest.fn(async () => { throw new ReadyCourseError(409, 'The course cannot be published yet: MONTHLY_NOT_AVAILABLE.', 'MONTHLY_NOT_AVAILABLE'); }),
    setDeliveryMode: jest.fn(), startReadyCourseBuild: jest.fn(), unpublishReadyCourse: jest.fn(), updateReadyCourseSettings: jest.fn(),
    previewRagUpdate: jest.fn(), createRagUpdateDraft: jest.fn(),
    recomputeLegacyDurations: jest.fn(async (_id: string, opts: { dryRun: boolean }) => ({ candidates: 1, skipped: 0, applied: !opts.dryRun, changes: [{ lessonId: 'l1', title: 'L1', fromSeconds: 2100, toSeconds: 1080, source: 'ESTIMATE' }] })),
  };
});

import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import * as agent from '../../services/readyCourseAgent';
import { logAdminAction } from '../../services/account/auditLogService';
import router from '../admin/adminReadyCourses';

const db = prisma as any;
const token = jwt.sign({ userId: 'admin', email: 'admin@example.test', role: 'SuperAdmin' }, JWT_SECRET);
let server: Server;
let base: string;
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use('/api/admin/ready-courses', router);
  server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/ready-courses`;
});
afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
beforeEach(() => {
  jest.clearAllMocks();
  db.user.findUnique.mockResolvedValue({ adminRole: 'SUPER_ADMIN', isBanned: false, deletionRequestedAt: null });
});
const call = (path: string, method = 'GET', body?: unknown, authenticated = true) =>
  fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(authenticated ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });

const valid = { title: 'Graphic design and AI tools', topic: 'Graphic design with AI tools for beginners', folderIds: ['7a2c9e10-4b1d-4f6a-8c3e-1d2e3f4a5a01'] };

test('signed-out and non-admin callers are refused', async () => {
  expect((await call('', 'GET', undefined, false)).status).toBe(401);
  db.user.findUnique.mockResolvedValue({ adminRole: null, isBanned: false, deletionRequestedAt: null });
  expect((await call('', 'POST', valid)).status).toBe(403);
  expect(agent.createReadyCourse).not.toHaveBeenCalled();
});

test('create: defaults to 99 GEL one-time, refuses a request without verified sources', async () => {
  const ok = await call('', 'POST', valid);
  expect(ok.status).toBe(202);
  expect(agent.createReadyCourse).toHaveBeenCalledWith(expect.objectContaining({ priceGel: 99, billingType: 'ONE_TIME', lessonCount: 12 }), 'admin');
  expect((await call('', 'POST', { ...valid, folderIds: [] })).status).toBe(400);
  expect((await call('', 'POST', { ...valid, billingType: 'WEEKLY' })).status).toBe(400);
  expect((await call('', 'POST', { ...valid, priceGel: 0 })).status).toBe(400);
});

test('list by kind: an unknown kind is a 400, the two kinds are separate calls', async () => {
  expect((await call('?kind=LIVE')).status).toBe(200);
  expect(agent.listCoursesByKind).toHaveBeenCalledWith('LIVE');
  expect((await call('?kind=ALL')).status).toBe(400);
});

test('publish: a service refusal keeps its status and code', async () => {
  const res = await call('/c1/publish', 'POST');
  expect(res.status).toBe(409);
  expect(((await res.json()) as { code: string }).code).toBe('MONTHLY_NOT_AVAILABLE');
});

test('delivery mode accepts only the two kinds', async () => {
  expect((await call('/c1/delivery-mode', 'PATCH', { deliveryMode: 'AI_AGENT_COURSE' })).status).toBe(200);
  expect(agent.setDeliveryMode).toHaveBeenCalledWith('c1', 'AI_AGENT_COURSE');
  expect((await call('/c1/delivery-mode', 'PATCH', { deliveryMode: 'HYBRID' })).status).toBe(400);
});

test('recompute durations: admin only, a dry run by default, only a real run is audited', async () => {
  expect((await call('/c1/recompute-durations', 'POST', {}, false)).status).toBe(401);
  db.user.findUnique.mockResolvedValueOnce({ adminRole: null, isBanned: false, deletionRequestedAt: null }).mockResolvedValueOnce({ adminRole: null, isBanned: false, deletionRequestedAt: null });
  expect((await call('/c1/recompute-durations', 'POST', {})).status).toBe(403);
  expect((await call('/c1/recompute-durations', 'POST', { dryRun: 'yes' })).status).toBe(400);
  expect(agent.recomputeLegacyDurations).not.toHaveBeenCalled();

  const dry = await call('/c1/recompute-durations', 'POST', {});
  expect(dry.status).toBe(200);
  expect(agent.recomputeLegacyDurations).toHaveBeenLastCalledWith('c1', { dryRun: true });
  expect(((await dry.json()) as { data: { changes: unknown[]; applied: boolean } }).data).toMatchObject({ applied: false, changes: [{ lessonId: 'l1', toSeconds: 1080 }] });
  expect(logAdminAction).not.toHaveBeenCalled();

  expect((await call('/c1/recompute-durations', 'POST', { dryRun: false })).status).toBe(200);
  expect(agent.recomputeLegacyDurations).toHaveBeenLastCalledWith('c1', { dryRun: false });
  expect(logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'READY_COURSE_RECOMPUTE_DURATIONS', targetId: 'c1' }));
});
