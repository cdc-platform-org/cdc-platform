// "AI Business English for Startups": the study notes (original text, official allow-listed sources), their import into the knowledge library (RAG),
// the 300 GEL self-paced course setup (catalog lessons, AI teacher, review settings) and its purchase with a 300 GEL gift card. Real database; no AI model
// and no network (link checks are injected).
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../../lib/prisma';
import { JWT_SECRET } from '../../../utils/env';
import { createUser } from '../../../test/factories';
import { errorHandler } from '../../../middleware/errorHandler';
import learningCheckoutRoutes from '../../../routes/payments/learningCheckout';
import { findForbiddenCopy } from '../../../config/courseCopyStandards';
import { COURSE, DESCRIPTIONS, LESSON_COUNT, LOCALES, MENTOR_PROMPT, MODULES, OFFICIAL_SOURCES } from '../../../data/aiBusinessEnglish/course';
import { KNOWLEDGE_NOTES, noteFilename } from '../../../data/aiBusinessEnglish/knowledgeNotes';
import { retrieveGrounding } from '../../aiaKnowledge';
import { clearKnowledgeIndex } from '../../knowledgeBase';
import { isOfficialUrl } from '../../knowledgeCurator/sourceRegistry';
import { quotePromoToCheckout } from '../../payments/couponService';
import { setupCourse } from '../courseSetup';
import { importKnowledgeNotes } from '../knowledgeImport';

const PREFIX = 'ai-business-english/';
const users: string[] = [];
const promos: string[] = [];
let server: Server;
let base: string;

async function removeCourses(): Promise<void> {
  const courses = await prisma.course.findMany({ where: { titleEn: COURSE.titleEn }, include: { agentConfig: true } });
  const mentorIds = courses.map((c) => c.agentConfig?.mentorCourseId).filter((id): id is string => !!id);
  await prisma.bogPayment.deleteMany({ where: { referenceId: { in: courses.map((c) => c.id) } } });
  await prisma.courseEnrollment.deleteMany({ where: { courseId: { in: courses.map((c) => c.id) } } });
  await prisma.course.deleteMany({ where: { id: { in: courses.map((c) => c.id) } } });
  await prisma.mentorCourse.deleteMany({ where: { id: { in: mentorIds } } });
}

beforeAll(async () => {
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: PREFIX } } });
  await removeCourses();
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/payments', learningCheckoutRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: PREFIX } } });
  clearKnowledgeIndex();
  await removeCourses();
  await prisma.promoCode.deleteMany({ where: { id: { in: promos } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

async function person(adminRole?: 'SUPER_ADMIN') {
  const u = await createUser({ role: 'Student', ...(adminRole ? { adminRole } : {}) });
  users.push(u.id);
  return u;
}

describe('the study notes (data)', () => {
  it('cover all 5 modules, with unique files and a source only from the official allow-list', () => {
    expect(new Set(KNOWLEDGE_NOTES.map((n) => n.slug)).size).toBe(KNOWLEDGE_NOTES.length);
    for (const m of [1, 2, 3, 4, 5]) expect(KNOWLEDGE_NOTES.filter((n) => n.module === m).length).toBeGreaterThanOrEqual(3);
    for (const n of KNOWLEDGE_NOTES) {
      if (n.sourceUrl) expect(isOfficialUrl(n.sourceUrl)).toBe(true);
      else expect(n.body).toContain('no external source');
      expect(noteFilename(n).startsWith(PREFIX)).toBe(true);
    }
  });

  it('are original, bounded and safe: each says it is our own text, fits one library row, has no HTML and no free-trial wording', () => {
    for (const n of KNOWLEDGE_NOTES) {
      expect(n.body).toContain('Original CDC study notes');
      expect(n.body.length).toBeGreaterThan(600);
      expect(n.body.length).toBeLessThan(3900); // one document row (<= ~4000 characters); the library cuts it into search chunks
      expect(n.body).not.toMatch(/<[a-z!/][^>]*>/i);
      expect(findForbiddenCopy(n.body)).toEqual([]);
      // No long quotation of a source: only short example phrases and our own example prompts (about 320 characters at most) are quoted.
      expect(n.body).not.toMatch(/"[^"\n]{400,}"/);
    }
  });

  it('never present invented example figures as facts: a note with money or a big number says it is practice data', () => {
    for (const n of KNOWLEDGE_NOTES) {
      if (/\$\s?\d|\b\d{1,3},\d{3}\b|\d+ million/i.test(n.body)) expect(n.body).toMatch(/invent|practice data|your real|your own real|real or practice/i);
    }
  });

  it('the Cambridge note does not present the discontinued BEC exams as available', () => {
    const cefr = KNOWLEDGE_NOTES.find((n) => n.slug === 'm5-cefr-self-check')!;
    expect(cefr.body).toMatch(/discontinued elsewhere/);
  });
});

describe('import into the knowledge library', () => {
  const failingHost = 'ai.google.dev';
  const checkLink = async (url: string) => !url.includes(failingHost);

  it('a dry run writes nothing', async () => {
    const report = await importKnowledgeNotes({ apply: false, checkLink });
    expect(report.created).toHaveLength(KNOWLEDGE_NOTES.length);
    expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: { startsWith: PREFIX } } })).toBe(0);
  });

  it('creates PUBLISHED + PUBLIC tutorial documents in the business folder; verifiedAt only for links that answered', async () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const report = await importKnowledgeNotes({ apply: true, checkLink, now });
    expect(report.created).toHaveLength(KNOWLEDGE_NOTES.length);
    const rows = await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { startsWith: PREFIX } }, include: { folder: true, chunks: true } });
    expect(rows).toHaveLength(KNOWLEDGE_NOTES.length);
    for (const row of rows) {
      expect(row).toMatchObject({ status: 'PUBLISHED', visibility: 'PUBLIC', resourceType: 'TUTORIAL', createdBy: 'ADMIN' });
      expect(row.folder?.slug).toBe('business-office');
      expect(row.chunks.length).toBeGreaterThan(0); // indexed for search
      const note = KNOWLEDGE_NOTES.find((n) => noteFilename(n) === row.sourceFilename)!;
      expect(row.sourceUrl).toBe(note.sourceUrl);
      if (!note.sourceUrl) expect(row.verifiedAt).toBeNull();
      else if (note.sourceUrl.includes(failingHost)) expect(row.verifiedAt).toBeNull();
      else expect(row.verifiedAt?.toISOString()).toBe(now.toISOString());
    }
    expect(report.unverified.length).toBe(KNOWLEDGE_NOTES.filter((n) => n.sourceUrl?.includes(failingHost)).length);
  });

  it('is idempotent and never overwrites what an admin edited (unless asked to)', async () => {
    expect((await importKnowledgeNotes({ apply: true, checkLink })).created).toHaveLength(0);
    const file = noteFilename(KNOWLEDGE_NOTES[0]);
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: file }, data: { content: 'EDITED BY AN ADMIN' } });
    const again = await importKnowledgeNotes({ apply: true, checkLink });
    expect(again.skipped).toContain(file);
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: file } })).content).toBe('EDITED BY AN ADMIN');
    const replaced = await importKnowledgeNotes({ apply: true, overwrite: true, checkLink });
    expect(replaced.replaced).toContain(file);
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: file } })).content).toContain('Original CDC study notes');
  });

  it('the notes are found by the platform retrieval (RAG), one topic per module', async () => {
    clearKnowledgeIndex();
    const find = async (q: string) => (await retrieveGrounding([q], { topK: 5 }))?.excerpts.map((e) => e.title) ?? [];
    expect(await find('one-sentence description and hook of a startup pitch')).toContain('Startup pitch in English: the hook and the one-sentence description');
    expect(await find('SAFE valuation cap liquidation preference term sheet vocabulary')).toContain('Term sheet, SAFE and negotiation vocabulary for founders');
    expect(await find('handling objections price timing security competitor')).toContain('Handling objections in English: price, timing, security, competitors');
    expect(await find('prompting an AI assistant business emails role context constraints')).toContain('Prompting an AI assistant to write business emails');
    expect(await find('answering tough investor questions bridge answer evidence')).toContain('Answering tough investor questions with confidence');
  });
});

describe('the 300 GEL self-paced course', () => {
  it('a dry run creates nothing', async () => {
    const report = await setupCourse({ apply: false });
    expect(report.created.length).toBeGreaterThan(0);
    expect(await prisma.course.count({ where: { titleEn: COURSE.titleEn } })).toBe(0);
  });

  it('is created as a DRAFT without the AI teacher until an admin account owns it; it cannot be put on sale incomplete', async () => {
    const report = await setupCourse({ apply: true, publish: true });
    const course = await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn }, include: { sections: { include: { lessons: true } }, agentConfig: true } });
    expect(course).toMatchObject({ originalPrice: 30000, status: 'DRAFT', language: 'BOTH', title: COURSE.titleKa });
    expect(course.teachingLanguages.sort()).toEqual([...LOCALES].sort());
    expect(course.sections).toHaveLength(MODULES.length);
    expect(course.sections.flatMap((s) => s.lessons)).toHaveLength(LESSON_COUNT);
    expect(course.agentConfig?.mentorCourseId ?? null).toBeNull();
    expect(report.notes.join(' ')).toMatch(/--teacher-email/);
    expect(report.notes.join(' ')).toMatch(/NOT published/);
    expect(await prisma.exam.count({ where: { courseId: course.id } })).toBe(0); // no exam: the lecturer / attendance gate does not fit a self-paced AI course
  });

  it('with an admin owner it builds the AI teacher: 15 open lessons linked to the catalog, role-play instructions, official-only monthly review, pass bar', async () => {
    const admin = await person('SUPER_ADMIN');
    const now = new Date();
    await setupCourse({ apply: true, teacherEmail: admin.email, now });
    const course = await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn }, include: { agentConfig: true } });
    const config = course.agentConfig!;
    expect(config).toMatchObject({ targetLanguage: 'en', officialSourcesOnly: true, newsWindowDays: 30, updateIntervalDays: 30, lessonPassScore: 70, autoPublish: false, autoUpdateEnabled: true });
    expect(config.systemPromptExtra).toBe(MENTOR_PROMPT);
    expect(MENTOR_PROMPT.length).toBeLessThanOrEqual(4000);
    expect(MENTOR_PROMPT).toMatch(/foreign investor/);
    expect(MENTOR_PROMPT).toMatch(/B2B client/);
    expect(MENTOR_PROMPT).toMatch(/corrections of the English/);
    expect(MENTOR_PROMPT).toMatch(/not a real investor or client/); // it never pretends to be a real person
    expect(MENTOR_PROMPT).toMatch(/Never write, complete or rewrite the learner's answers to the lesson's graded tasks or homework/); // the pass bar stays the learner's own work
    expect(config.nextReviewDueAt!.getTime() - now.getTime()).toBeGreaterThan(29 * 86_400_000);
    expect(config.nextReviewDueAt!.getTime() - now.getTime()).toBeLessThan(31 * 86_400_000);

    const lessons = await prisma.mentorLesson.findMany({ where: { courseId: config.mentorCourseId! }, orderBy: { position: 'asc' } });
    expect(lessons).toHaveLength(LESSON_COUNT);
    expect(lessons.every((l) => l.date.getTime() < Date.now())).toBe(true); // self-paced: no lesson waits for a date
    const catalog = await prisma.lesson.findMany({ where: { section: { courseId: course.id } }, orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }], select: { id: true } });
    expect(lessons.map((l) => l.catalogLessonId)).toEqual(catalog.map((c) => c.id)); // lesson N of the AI teacher = catalog lesson N
    expect(await prisma.courseKnowledgeSource.findMany({ where: { courseId: course.id } }).then((r) => r.map((s) => s.url).sort())).toEqual(OFFICIAL_SOURCES.map((s) => s.url).sort());
    const v1 = await prisma.courseKnowledgeVersion.findFirstOrThrow({ where: { courseId: course.id }, include: { items: true } });
    expect(v1).toMatchObject({ version: 1, status: 'PUBLISHED', generatedBy: 'SEED' });
    expect(config.activeKnowledgeVersionId).toBe(v1.id);
  });

  it('every description follows the copy standard and the course is idempotent to re-run', async () => {
    for (const l of LOCALES) expect(findForbiddenCopy(DESCRIPTIONS[l], l)).toEqual([]);
    const course = await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn } });
    const before = await Promise.all([prisma.courseSection.count({ where: { courseId: course.id } }), prisma.lesson.count({ where: { section: { courseId: course.id } } }), prisma.mentorCourse.count(), prisma.courseKnowledgeSource.count({ where: { courseId: course.id } })]);
    const again = await setupCourse({ apply: true });
    expect(again.created).toEqual([]);
    const after = await Promise.all([prisma.courseSection.count({ where: { courseId: course.id } }), prisma.lesson.count({ where: { section: { courseId: course.id } } }), prisma.mentorCourse.count(), prisma.courseKnowledgeSource.count({ where: { courseId: course.id } })]);
    expect(after).toEqual(before);
    expect(await prisma.course.count({ where: { titleEn: COURSE.titleEn } })).toBe(1);
  });

  it('a lesson of the AI teacher that is not linked to its catalog lesson keeps the course off sale (it could never count towards the certificate)', async () => {
    const course = await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn }, include: { agentConfig: true } });
    const mentorCourseId = course.agentConfig!.mentorCourseId!;
    const lesson = await prisma.mentorLesson.findFirstOrThrow({ where: { courseId: mentorCourseId, position: 3 } });
    await prisma.mentorLesson.update({ where: { id: lesson.id }, data: { catalogLessonId: null } });
    const report = await setupCourse({ apply: true, publish: true });
    expect(report.notes.join(' ')).toMatch(/NOT published/);
    expect((await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn } })).status).toBe('DRAFT');
    // A link to a catalog lesson that no longer exists (deleted and re-created) is just as broken.
    await prisma.mentorLesson.update({ where: { id: lesson.id }, data: { catalogLessonId: 'a-deleted-catalog-lesson' } });
    const dangling = await setupCourse({ apply: true, publish: true });
    expect(dangling.notes.join(' ')).toMatch(/NOT published/);
    expect((await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn } })).status).toBe('DRAFT');
    await prisma.mentorLesson.update({ where: { id: lesson.id }, data: { catalogLessonId: lesson.catalogLessonId } });
  });

  it('goes on sale only when the admin asks for it, and only a complete course', async () => {
    const report = await setupCourse({ apply: true, publish: true });
    expect(report.status).toBe('PUBLISHED');
    expect((await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn } })).status).toBe('PUBLISHED');
  });
});

describe('buying it with a 300 GEL gift card', () => {
  const token = (u: { id: string; role: string; email: string }) => jwt.sign({ userId: u.id, role: u.role, email: u.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  const giftCard = async (amount: number) => {
    const p = await prisma.promoCode.create({ data: { code: `GC${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}`.toUpperCase(), discountAmount: amount, isGiftCard: true } });
    promos.push(p.id);
    return p;
  };

  it('a 300 GEL card covers the 30000 tetri price exactly: no card payment, instant enrollment', async () => {
    const course = await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn } });
    const student = await person();
    const card = await giftCard(30000);
    const res = await fetch(`${base}/api/payments/checkout/course/${course.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.18.77.1', Authorization: `Bearer ${token(student)}` },
      body: JSON.stringify({ promoCode: card.code }),
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ enrolled: true, redirectUrl: null });
    expect(await prisma.courseEnrollment.count({ where: { userId: student.id, courseId: course.id } })).toBe(1);
    const payment = await prisma.bogPayment.findFirstOrThrow({ where: { userId: student.id, referenceId: course.id } });
    expect(payment).toMatchObject({ status: 'COMPLETED', amount: 0, giftCardAmount: 30000 });
  });

  it('a smaller card (200 GEL) leaves 100 GEL to pay; the course is not free', async () => {
    const course = await prisma.course.findFirstOrThrow({ where: { titleEn: COURSE.titleEn } });
    const card = await giftCard(20000);
    const quote = await quotePromoToCheckout(card.code, 'COURSE', course.id, course.originalPrice);
    expect(quote.chargeAmount).toBe(10000);
  });

  it('a draft course cannot be bought at all', async () => {
    const draft = await prisma.course.create({ data: { title: 'Draft', description: 'd', category: 'x', lessons: [], originalPrice: 30000, status: 'DRAFT' } });
    const student = await person();
    const res = await fetch(`${base}/api/payments/checkout/course/${draft.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.18.77.2', Authorization: `Bearer ${token(student)}` }, body: '{}' });
    expect(res.status).toBe(404);
    await prisma.course.delete({ where: { id: draft.id } });
  });
});
