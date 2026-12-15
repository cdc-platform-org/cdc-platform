// Exam violation evidence (camera frame captured at the moment of a proctoring violation): upload gate for the
// candidate, owner/admin-only viewing through a short SAS link, deletion and the retention purge. The database is the
// shared test one; Azure is replaced by an in-memory fake so no network call is made.
import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import { errorHandler } from '../../middleware/errorHandler';
import examEvidenceRouter from '../examEvidence';
import examProctoringRouter from '../examProctoring';
import { uploadToSpace } from '../../services/storage';
import { deleteLiveTrainingEvidence, deleteOwnerEvidence, deleteSessionEvidence, purgeExpiredEvidence } from '../../services/examEvidence';

const store = new Map<string, Buffer>();
const mockDelete = jest.fn(async (_space: string, key: string) => {
  store.delete(key);
});
const mockSign = jest.fn(async (_space: string, key: string, minutes: number) => ({ url: `https://blob.test/${key}?sig=abc`, expiresInMinutes: minutes }));
jest.mock('../../services/integrations/privateBlobStorage', () => ({
  assertPrivateBlobContainer: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../services/storage', () => ({
  uploadToSpace: jest.fn(async (space: string, input: { buffer: Buffer; folder?: string; filename: string }) => {
    const key = `${input.folder}/${input.filename}`;
    store.set(key, input.buffer);
    return { key, url: `cdcblob://${key}`, provider: 'azure-blob', space };
  }),
  getStorage: jest.fn(() => ({
    delete: (space: string, key: string) => mockDelete(space, key),
    exists: async (_space: string, key: string) => store.has(key),
    getAuthorizedDownload: (space: string, key: string, minutes: number) => mockSign(space, key, minutes),
  })),
}));

let server: Server;
let base: string;
const tokenFor = (user: { id: string; role: string; email: string }) => jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '5m' });

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/exam-proctoring/evidence', examEvidenceRouter);
  app.use('/exam-proctoring', examProctoringRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});
beforeEach(() => {
  process.env.EXAM_EVIDENCE_ENABLED = 'true';
  delete process.env.EXAM_EVIDENCE_RETENTION_DAYS;
  store.clear();
  mockDelete.mockClear();
  mockSign.mockClear();
});
afterAll(() => {
  delete process.env.EXAM_EVIDENCE_ENABLED;
});

async function frame(width = 800, height = 600) {
  return sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 200 } } }).jpeg({ quality: 90 }).toBuffer();
}

async function makeAttempt(opts: { consent?: boolean; status?: 'IN_PROGRESS' | 'COMPLETED'; ownerIsAdmin?: boolean } = {}) {
  // An admin-team owner passes the proctoring tool-access gate without a trial/pass (digitalToolAccessService).
  const owner = await createUser(opts.ownerIsAdmin ? { adminRole: 'MANAGER' } : {});
  const session = await prisma.examSession.create({
    data: {
      businessId: owner.id,
      title: 'Evidence exam',
      topic: 'Topic',
      questions: { create: [{ order: 0, type: 'MCQ', question: 'Q?', options: { A: 'a', B: 'b', C: 'c', D: 'd' }, correctAnswer: 'A' }] },
    },
  });
  const submission = await prisma.examSubmission.create({
    data: {
      examSessionId: session.id,
      candidateName: 'Student',
      candidateEmail: 'student@example.test',
      status: opts.status ?? 'IN_PROGRESS',
      evidenceConsentAt: opts.consent === false ? null : new Date(),
    },
  });
  return { owner, session, submission };
}

async function upload(
  submissionToken: string,
  fields: Record<string, string> = { type: 'MULTIPLE_FACES' },
  file: Buffer | null = null,
  mime = 'image/jpeg'
) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file) form.append('frame', new Blob([new Uint8Array(file)], { type: mime }), 'frame.jpg');
  const res = await fetch(`${base}/exam-proctoring/evidence/frames/${submissionToken}`, { method: 'POST', body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function authed(method: string, path: string, token?: string) {
  const res = await fetch(`${base}/exam-proctoring/evidence${path}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

describe('candidate frame upload', () => {
  it('stores a re-encoded frame and returns no storage location', async () => {
    const { submission, session } = await makeAttempt();
    const sent = await frame(1920, 1080);
    const res = await upload(submission.candidateToken, { type: 'MULTIPLE_FACES', reason: 'multiple_faces', confidence: '0.91', detectedAt: new Date().toISOString() }, sent);
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ id: expect.any(String), capturedAt: expect.any(String) });
    expect(JSON.stringify(res.body)).not.toMatch(/blob|cdcblob|exam-evidence/);

    const row = await prisma.proctoringEvidence.findFirstOrThrow({ where: { submissionId: submission.id } });
    expect(row).toMatchObject({ type: 'MULTIPLE_FACES', severity: 'HIGH', reason: 'multiple_faces', confidence: 0.91, source: 'CAMERA', mime: 'image/jpeg' });
    expect(row.blobKey.startsWith(`exam-evidence/${session.id}/${submission.id}/`)).toBe(true);
    expect(row.bytes).toBeGreaterThan(0);
    const stored = store.get(row.blobKey)!;
    expect(stored.length).toBe(row.bytes);
    expect((await sharp(stored).metadata()).width).toBeLessThanOrEqual(640);
  });

  it('links the frame to the matching violation row recorded a moment earlier', async () => {
    const { submission } = await makeAttempt();
    const event = await prisma.proctoringEvent.create({ data: { submissionId: submission.id, type: 'FACE_MISSING' } });
    const res = await upload(submission.candidateToken, { type: 'FACE_MISSING' }, await frame());
    expect(res.status).toBe(201);
    expect((await prisma.proctoringEvidence.findFirstOrThrow({ where: { submissionId: submission.id } })).eventId).toBe(event.id);
  });

  it('is refused while the feature switch is off', async () => {
    process.env.EXAM_EVIDENCE_ENABLED = 'false';
    const { submission } = await makeAttempt();
    const res = await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EVIDENCE_DISABLED');
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: submission.id } })).toBe(0);
  });

  it('is refused when the student did not accept the evidence notice', async () => {
    const { submission } = await makeAttempt({ consent: false });
    const res = await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_CONSENT');
    expect(store.size).toBe(0);
  });

  it('404s on an unknown token and 409s once the attempt is over', async () => {
    expect((await upload('00000000-0000-0000-0000-000000000000', { type: 'TAB_SWITCH' }, await frame())).status).toBe(404);
    const { submission } = await makeAttempt({ status: 'COMPLETED' });
    const res = await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    expect(res.status).toBe(409);
    expect(store.size).toBe(0);
  });

  it('validates the body: missing file, wrong type, bad confidence, non-JPEG bytes', async () => {
    const { submission } = await makeAttempt();
    expect((await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, null)).status).toBe(400);
    expect((await upload(submission.candidateToken, { type: 'NOT_A_TYPE' }, await frame())).status).toBe(400);
    expect((await upload(submission.candidateToken, { type: 'TAB_SWITCH', confidence: '7' }, await frame())).status).toBe(400);
    expect((await upload(submission.candidateToken, { type: 'TAB_SWITCH', reason: '<script>' }, await frame())).status).toBe(400);
    const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#fff' } }).png().toBuffer();
    const bad = await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, png, 'image/jpeg');
    expect(bad.status).toBe(415);
    expect(store.size).toBe(0);
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: submission.id } })).toBe(0);
  });

  it('rejects an oversized upload before decoding it', async () => {
    const { submission } = await makeAttempt();
    const res = await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, Buffer.alloc(900 * 1024, 0xff));
    expect(res.status).toBe(413);
    expect(store.size).toBe(0);
  });

  it('keeps a same-type cooldown but accepts a different violation type straight away', async () => {
    const { submission } = await makeAttempt();
    expect((await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame())).status).toBe(201);
    const again = await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    expect(again.status).toBe(429);
    expect(again.body.code).toBe('EVIDENCE_COOLDOWN');
    expect(store.size).toBe(1); // the rejected frame is not left behind in storage
    expect((await upload(submission.candidateToken, { type: 'FACE_MISSING' }, await frame())).status).toBe(201);
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: submission.id } })).toBe(2);
  });

  it('stops after the per-attempt cap', async () => {
    const { submission } = await makeAttempt();
    const old = new Date(Date.now() - 10 * 60_000);
    await prisma.proctoringEvidence.createMany({
      data: Array.from({ length: 40 }, (_, i) => ({ submissionId: submission.id, type: 'TAB_SWITCH' as const, severity: 'MEDIUM' as const, blobKey: `k/${i}`, bytes: 10, capturedAt: old })),
    });
    const res = await upload(submission.candidateToken, { type: 'FACE_MISSING' }, await frame());
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('EVIDENCE_CAP');
    expect(store.size).toBe(0);
  });
});

describe('review follow-ups (orphan pictures, audit, retention promise)', () => {
  it('a refused frame never reaches storage, and a failed upload leaves no row behind', async () => {
    const { submission } = await makeAttempt();
    const mockedUpload = uploadToSpace as unknown as jest.Mock;
    mockedUpload.mockClear();
    expect((await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame())).status).toBe(201);
    expect(mockedUpload).toHaveBeenCalledTimes(1);
    // Same type inside the cooldown: refused before anything is stored.
    mockedUpload.mockClear();
    expect((await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame())).status).toBe(429);
    expect(mockedUpload).not.toHaveBeenCalled();
    // Storage failing after the row was reserved: the row is taken back.
    mockedUpload.mockRejectedValueOnce(new Error('storage down'));
    const failed = await upload(submission.candidateToken, { type: 'FACE_MISSING' }, await frame());
    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: submission.id, type: 'FACE_MISSING' } })).toBe(0);
  });

  it('an admin opening someone else frames is refused (503) when the audit row cannot be written, and nothing is returned', async () => {
    const { submission } = await makeAttempt();
    await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    const admin = await createUser({ adminRole: 'MANAGER' });
    const spy = jest.spyOn(prisma.auditLog, 'create').mockRejectedValueOnce(new Error('db blip'));
    const res = await authed('GET', `/submissions/${submission.id}`, tokenFor(admin));
    spy.mockRestore();
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('AUDIT_UNAVAILABLE');
    // and the normal path still writes the trace
    expect((await authed('GET', `/submissions/${submission.id}`, tokenFor(admin))).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { performedById: admin.id, action: 'examEvidence.list', targetId: submission.id } })).toBe(1);
  });

  it('frames expire on the retention period named at consent, not on a later setting', async () => {
    const { submission } = await makeAttempt();
    await prisma.examSubmission.update({ where: { id: submission.id }, data: { evidenceRetentionDays: 7 } });
    process.env.EXAM_EVIDENCE_RETENTION_DAYS = '90';
    expect((await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame())).status).toBe(201);
    const row = await prisma.proctoringEvidence.findFirstOrThrow({ where: { submissionId: submission.id } });
    const days = (row.expiresAt!.getTime() - row.capturedAt.getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
  });
});

describe('exam-wide ceiling (someone filling it must not lock out real students)', () => {
  const rows = (submissionId: string, n: number, tag: string) => {
    const old = new Date(Date.now() - 10 * 60_000);
    return Array.from({ length: n }, (_, i) => ({ submissionId, type: 'TAB_SWITCH' as const, severity: 'MEDIUM' as const, blobKey: `${tag}/${i}`, bytes: 10, capturedAt: old }));
  };
  const newAttempt = (examSessionId: string) =>
    prisma.examSubmission.create({ data: { examSessionId, candidateName: 'S', candidateEmail: 's@example.test', evidenceConsentAt: new Date() } });

  it('at the ceiling a fresh attempt still gets its reserved pictures, then is refused', async () => {
    const { session, submission: attacker } = await makeAttempt();
    // The ceiling is filled by many attempts (40 each is the per-attempt cap).
    for (let i = 0; i < 125; i++) {
      const a = i === 0 ? attacker : await newAttempt(session.id);
      await prisma.proctoringEvidence.createMany({ data: rows(a.id, 40, `fill/${i}`) });
    }
    expect(await prisma.proctoringEvidence.count({ where: { submission: { examSessionId: session.id } } })).toBe(5000);

    const student = await newAttempt(session.id);
    const first = await upload(student.candidateToken, { type: 'FACE_MISSING' }, await frame());
    expect(first.status).toBe(201);
    await prisma.proctoringEvidence.createMany({ data: rows(student.id, 4, 'own') });
    const sixth = await upload(student.candidateToken, { type: 'MULTIPLE_FACES' }, await frame());
    expect(sixth.status).toBe(429);
    expect(sixth.body.code).toBe('EVIDENCE_CAP');
  }, 120_000);
});

describe('reading evidence (owner and admin only)', () => {
  async function withFrame() {
    const ctx = await makeAttempt();
    const res = await upload(ctx.submission.candidateToken, { type: 'MULTIPLE_FACES', reason: 'multiple_faces', confidence: '0.8' }, await frame());
    return { ...ctx, evidenceId: res.body.data.id as string };
  }

  it('requires a signed-in user', async () => {
    const { submission, evidenceId } = await withFrame();
    expect((await authed('GET', `/submissions/${submission.id}`)).status).toBe(401);
    expect((await authed('GET', `/items/${evidenceId}/url`)).status).toBe(401);
    expect((await authed('DELETE', `/submissions/${submission.id}`)).status).toBe(401);
  });

  it('lists metadata for the session owner, without storage keys', async () => {
    const { owner, submission, evidenceId } = await withFrame();
    const res = await authed('GET', `/submissions/${submission.id}`, tokenFor(owner));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ id: evidenceId, type: 'MULTIPLE_FACES', severity: 'HIGH', reason: 'multiple_faces', confidence: 0.8, capturedAt: expect.any(String) }),
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/blobKey|exam-evidence|cdcblob/);
  });

  it('hides it from every other account, as if it did not exist', async () => {
    const { submission, evidenceId } = await withFrame();
    const stranger = await createUser();
    const moderator = await createUser({ adminRole: 'MODERATOR' });
    for (const who of [stranger, moderator]) {
      const t = tokenFor(who);
      expect((await authed('GET', `/submissions/${submission.id}`, t)).status).toBe(404);
      expect((await authed('GET', `/items/${evidenceId}/url`, t)).status).toBe(404);
      expect((await authed('DELETE', `/submissions/${submission.id}`, t)).status).toBe(404);
    }
    expect(mockSign).not.toHaveBeenCalled();
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: submission.id } })).toBe(1);
  });

  it('lets a SUPER_ADMIN or MANAGER review any exam', async () => {
    const { submission, evidenceId } = await withFrame();
    for (const tier of ['SUPER_ADMIN', 'MANAGER'] as const) {
      const admin = await createUser({ adminRole: tier });
      expect((await authed('GET', `/submissions/${submission.id}`, tokenFor(admin))).status).toBe(200);
      expect((await authed('GET', `/items/${evidenceId}/url`, tokenFor(admin))).status).toBe(200);
    }
  });

  it('returns a 5 minute signed link that is never cached', async () => {
    const { owner, evidenceId } = await withFrame();
    const res = await fetch(`${base}/exam-proctoring/evidence/items/${evidenceId}/url`, { headers: { Authorization: `Bearer ${tokenFor(owner)}` } });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toMatch(/no-store/);
    const body = (await res.json()) as { data: { url: string; expiresInMinutes: number } };
    expect(body.data.url).toMatch(/^https:\/\/blob\.test\/exam-evidence\/.+\?sig=abc$/);
    expect(body.data.expiresInMinutes).toBe(5);
    expect(mockSign).toHaveBeenCalledWith('private-media', expect.stringContaining('exam-evidence/'), 5);
  });

  it('deletes the stored frames and their rows on request', async () => {
    const { owner, submission, evidenceId } = await withFrame();
    expect(store.size).toBe(1);
    const res = await authed('DELETE', `/submissions/${submission.id}`, tokenFor(owner));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ deleted: 1 });
    expect(store.size).toBe(0);
    expect(await prisma.proctoringEvidence.findUnique({ where: { id: evidenceId } })).toBeNull();
    // the violation counts themselves are not touched
    expect((await authed('GET', `/submissions/${submission.id}`, tokenFor(owner))).body.data).toEqual([]);
  });
});

describe('deleting an exam removes its frames', () => {
  it('DELETE /sessions/:id deletes the blobs before the rows cascade away', async () => {
    const { owner, session, submission } = await makeAttempt({ ownerIsAdmin: true });
    await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    expect(store.size).toBe(1);
    const res = await fetch(`${base}/exam-proctoring/sessions/${session.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${tokenFor(owner)}` } });
    expect(res.status).toBe(204);
    expect(store.size).toBe(0);
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: submission.id } })).toBe(0);
    expect(await prisma.examSession.findUnique({ where: { id: session.id } })).toBeNull();
  });
});

describe('cleanup when the exam, training or account goes away', () => {
  it('deleteOwnerEvidence removes every frame of the owner exams and nobody else', async () => {
    const mine = await makeAttempt();
    const theirs = await makeAttempt();
    await upload(mine.submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    await upload(theirs.submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    expect(store.size).toBe(2);
    expect(await deleteOwnerEvidence(mine.owner.id)).toBe(1);
    expect(store.size).toBe(1);
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: mine.submission.id } })).toBe(0);
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: theirs.submission.id } })).toBe(1);
  });

  it('deleteSessionEvidence throws and keeps the rows when a blob cannot be removed, so the caller never cascades them away', async () => {
    const { session, submission } = await makeAttempt();
    await upload(submission.candidateToken, { type: 'TAB_SWITCH' }, await frame());
    mockDelete.mockImplementationOnce(async () => undefined); // storage "succeeds" but the blob is still there
    await expect(deleteSessionEvidence(session.id)).rejects.toMatchObject({ code: 'DELETE_INCOMPLETE' });
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: submission.id } })).toBe(1);
    // next try works
    expect(await deleteSessionEvidence(session.id)).toBe(1);
  });

  it('deleteLiveTrainingEvidence removes the frames of that training final exams only', async () => {
    const owner = await createUser({ adminRole: 'MANAGER' });
    const training = await prisma.liveTraining.create({
      data: { title: 'T', description: 'D', category: 'c', scheduledAt: new Date(), maxCapacity: 5, createdByUserId: owner.id },
    });
    const session = await prisma.examSession.create({ data: { businessId: owner.id, liveTrainingId: training.id, title: 'Final exam', topic: 'Topic' } });
    const inTraining = await prisma.examSubmission.create({ data: { examSessionId: session.id, candidateName: 'A', candidateEmail: 'a@example.test', evidenceConsentAt: new Date() } });
    const other = await makeAttempt();
    await upload(inTraining.candidateToken, { type: 'FACE_MISSING' }, await frame());
    await upload(other.submission.candidateToken, { type: 'FACE_MISSING' }, await frame());
    expect(await deleteLiveTrainingEvidence(training.id)).toBe(1);
    expect(await prisma.proctoringEvidence.count({ where: { submissionId: other.submission.id } })).toBe(1);
    await prisma.liveTraining.delete({ where: { id: training.id } });
  });
});

describe('retention purge', () => {
  it('removes frames older than the retention window and keeps the rest', async () => {
    const { submission } = await makeAttempt();
    const day = 24 * 60 * 60 * 1000;
    const mk = (blobKey: string, ageDays: number) =>
      prisma.proctoringEvidence.create({ data: { submissionId: submission.id, type: 'TAB_SWITCH', severity: 'MEDIUM', blobKey, bytes: 5, capturedAt: new Date(Date.now() - ageDays * day) } });
    const oldRow = await mk('exam-evidence/x/y/old.jpg', 31);
    const freshRow = await mk('exam-evidence/x/y/fresh.jpg', 3);
    store.set('exam-evidence/x/y/old.jpg', Buffer.from('a'));
    store.set('exam-evidence/x/y/fresh.jpg', Buffer.from('b'));

    const removed = await purgeExpiredEvidence();
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await prisma.proctoringEvidence.findUnique({ where: { id: oldRow.id } })).toBeNull();
    expect(await prisma.proctoringEvidence.findUnique({ where: { id: freshRow.id } })).not.toBeNull();
    expect(store.has('exam-evidence/x/y/old.jpg')).toBe(false);
    expect(store.has('exam-evidence/x/y/fresh.jpg')).toBe(true);
  });

  it('honours a longer EXAM_EVIDENCE_RETENTION_DAYS', async () => {
    process.env.EXAM_EVIDENCE_RETENTION_DAYS = '90';
    const { submission } = await makeAttempt();
    const row = await prisma.proctoringEvidence.create({
      data: { submissionId: submission.id, type: 'TAB_SWITCH', severity: 'MEDIUM', blobKey: 'exam-evidence/x/y/mid.jpg', bytes: 5, capturedAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000) },
    });
    await purgeExpiredEvidence();
    expect(await prisma.proctoringEvidence.findUnique({ where: { id: row.id } })).not.toBeNull();
  });
});

describe('student notice and consent (exam start)', () => {
  async function startBody(token: string, body: unknown) {
    const res = await fetch(`${base}/exam-proctoring/candidate/${token}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as any };
  }

  it('tells the exam page whether evidence capture is on', async () => {
    const { session } = await makeAttempt();
    const on = await (await fetch(`${base}/exam-proctoring/candidate/${session.candidateToken}`)).json();
    expect((on as any).data.evidenceEnabled).toBe(true);
    expect((on as any).data.evidenceRetentionDays).toBe(30);
    process.env.EXAM_EVIDENCE_ENABLED = 'false';
    const off = await (await fetch(`${base}/exam-proctoring/candidate/${session.candidateToken}`)).json();
    expect((off as any).data.evidenceEnabled).toBe(false);
  });

  it('records the consent time only when the student accepted and the feature is on', async () => {
    const { session } = await makeAttempt();
    const accepted = await startBody(session.candidateToken, { candidateName: 'Ann', candidateEmail: 'ann@example.test', evidenceConsent: true });
    expect(accepted.status).toBe(201);
    const a = await prisma.examSubmission.findUniqueOrThrow({ where: { candidateToken: accepted.body.data.submissionToken } });
    expect(a.evidenceConsentAt).not.toBeNull();

    const declined = await startBody(session.candidateToken, { candidateName: 'Bob', candidateEmail: 'bob@example.test' });
    expect(declined.status).toBe(201);
    const b = await prisma.examSubmission.findUniqueOrThrow({ where: { candidateToken: declined.body.data.submissionToken } });
    expect(b.evidenceConsentAt).toBeNull();

    process.env.EXAM_EVIDENCE_ENABLED = 'false';
    const off = await startBody(session.candidateToken, { candidateName: 'Cy', candidateEmail: 'cy@example.test', evidenceConsent: true });
    const c = await prisma.examSubmission.findUniqueOrThrow({ where: { candidateToken: off.body.data.submissionToken } });
    expect(c.evidenceConsentAt).toBeNull();
  });
});
