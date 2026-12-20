/**
 * Mastery Drill — the shared question bank of a lesson: claimed, written ONCE per lesson and locale by one main-model call,
 * checked by code (drillBankValidation.ts) and then reused by every learner of the group for free. When the teacher edits
 * the lesson the bank goes STALE: its questions are retired (history kept) and the next learner's request writes a new one.
 * The teacher's list / hide lives in drillTeacher.ts.
 * Exports: DRILL_PER_TOPIC, EXAM_PER_TOPIC, MAX_BANK_TRIES, BankClaim, decideClaim, claimBank, releaseClaim, writeBank,
 * markLessonBankStale.
 *
 * Cost (docs/DETERMINISTIC_FIRST.md §5): ~5k input + ~7k output tokens on the main tier, about $0.08 (0.2 GEL) per lesson
 * and locale, once for the whole group - instead of one model call per learner and practice round. The learner whose
 * request starts it spends one 'aiCalls' unit and the call is metered to them, as the shared theory page does
 * (lessonTheory.ts). A lesson can cost at most MAX_BANK_TRIES bank calls, ever.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { jsonWithModel } from './mentorModels';
import type { MentorMeter } from './aiCostLedger';
import { buildDrillBankPrompt, DRILL_BANK_PROMPT_VERSION, type BankLessonInput } from './prompts/drillPrompts';
import { rawBankSchema, validateBankItems } from './drillBankValidation';

/** Questions per topic the drill may show; the next EXAM_PER_TOPIC are kept back for the final exam. */
export const DRILL_PER_TOPIC = 5;
export const EXAM_PER_TOPIC = 1;
export const MAX_BANK_TRIES = 3;
const BANK_TOPICS_MAX = 6;
const BANK_SOURCES_MAX = 6;
const SOURCE_CHARS = 1500;
const BANK_MAX_TOKENS = 9000;
const MIN_ITEMS = 3; // fewer usable questions = a failed bank, not a thin one
const STALE_GENERATING_MS = 6 * 60_000; // the model call has a 2-minute timeout and 2 rounds: older = the writer died
const RETRY_FAILED_MS = 15 * 60_000;

type BankRow = { id: string; status: string; startedAt: Date; tries: number };
export type BankClaim = 'CREATE' | 'TAKE_OVER' | 'WAIT' | 'READY' | 'GIVE_UP';

/** Pure: what a caller may do with the bank row of (lesson, locale) as it stands. */
export function decideClaim(row: BankRow | null, now: Date): BankClaim {
  if (!row) return 'CREATE';
  if (row.status === 'READY') return 'READY';
  if (row.status === 'STALE') return 'TAKE_OVER'; // the lesson was edited: tries start again from 0
  const age = now.getTime() - row.startedAt.getTime();
  if (row.status === 'GENERATING') return age > STALE_GENERATING_MS ? (row.tries >= MAX_BANK_TRIES ? 'GIVE_UP' : 'TAKE_OVER') : 'WAIT';
  if (row.tries >= MAX_BANK_TRIES) return 'GIVE_UP';
  return age > RETRY_FAILED_MS ? 'TAKE_OVER' : 'WAIT';
}

const isUniqueViolation = (err: unknown) => (err as { code?: string } | null)?.code === 'P2002';

/**
 * Claims the right to write the bank. Returns { bankId, claimedAt } when THIS caller must write it (and nobody else will
 * until the claim goes stale), otherwise the state the caller should report ('READY' / 'WAIT' / 'GIVE_UP').
 */
export async function claimBank(courseId: string, lessonId: string, locale: string, now = new Date()): Promise<{ bankId: string; claimedAt: Date } | { state: 'READY' | 'WAIT' | 'GIVE_UP' }> {
  const existing = await prisma.mentorQuestionBank.findUnique({ where: { lessonId_locale: { lessonId, locale } }, select: { id: true, status: true, startedAt: true, tries: true } });
  const decision = decideClaim(existing, now);
  if (decision === 'CREATE') {
    try {
      const row = await prisma.mentorQuestionBank.create({ data: { courseId, lessonId, locale, promptVersion: DRILL_BANK_PROMPT_VERSION, startedAt: now }, select: { id: true } });
      return { bankId: row.id, claimedAt: now };
    } catch (err) {
      if (isUniqueViolation(err)) return { state: 'WAIT' }; // another learner created it a moment ago
      throw err;
    }
  }
  if (decision !== 'TAKE_OVER' || !existing) return { state: decision as 'READY' | 'WAIT' | 'GIVE_UP' };
  // Compare-and-set on the old claim: of two learners taking over together, one wins.
  const taken = await prisma.mentorQuestionBank.updateMany({
    where: { id: existing.id, status: existing.status, startedAt: existing.startedAt },
    data: { status: 'GENERATING', startedAt: now, tries: { increment: 1 }, error: null, promptVersion: DRILL_BANK_PROMPT_VERSION },
  });
  return taken.count === 1 ? { bankId: existing.id, claimedAt: now } : { state: 'WAIT' };
}

/** Gives a claim back without counting it as a try (e.g. the learner's daily AI budget refused the call before it ran). */
export async function releaseClaim(bankId: string, claimedAt: Date, reason: string): Promise<void> {
  await prisma.mentorQuestionBank.updateMany({
    where: { id: bankId, status: 'GENERATING', startedAt: claimedAt },
    data: { status: 'FAILED', error: reason.slice(0, 200), startedAt: new Date(0), tries: { decrement: 1 } },
  });
}

// Lesson material only: the bank is shared, so nothing about the learner who triggered it goes into the prompt.
async function loadBankInput(lessonId: string, locale: string): Promise<BankLessonInput> {
  const lesson = await prisma.mentorLesson.findUniqueOrThrow({
    where: { id: lessonId },
    select: { title: true, objectives: true, topics: true, plan: true, sourceChunkIds: true, course: { select: { title: true, audience: true, instructions: true } } },
  });
  const plan = (lesson.plan ?? {}) as { summary?: string; keyPoints?: unknown };
  const chunks = lesson.sourceChunkIds.length
    ? await prisma.mentorSourceChunk.findMany({ where: { id: { in: lesson.sourceChunkIds.slice(0, BANK_SOURCES_MAX) } }, select: { heading: true, content: true } })
    : [];
  return {
    courseTitle: lesson.course.title,
    audience: lesson.course.audience,
    teacherInstructions: lesson.course.instructions,
    title: lesson.title,
    summary: typeof plan.summary === 'string' ? plan.summary : '',
    objectives: lesson.objectives,
    topics: lesson.topics.slice(0, BANK_TOPICS_MAX),
    keyPoints: Array.isArray(plan.keyPoints) ? plan.keyPoints.filter((k): k is string => typeof k === 'string') : [],
    sources: chunks.map((c) => ({ heading: c.heading, text: c.content.slice(0, SOURCE_CHARS) })),
    locale,
  };
}

/**
 * Writes the claimed bank: one model call, code checks, then the questions and READY in one transaction - only while the
 * claim is still ours (a writer that was taken over for being too slow stores nothing). Never throws: a failure is stored
 * on the row (FAILED + error) and retried later by decideClaim. Runs in the background of the request that claimed it.
 */
export async function writeBank(bankId: string, claimedAt: Date, meter: MentorMeter): Promise<void> {
  try {
    const bank = await prisma.mentorQuestionBank.findUniqueOrThrow({ where: { id: bankId }, select: { courseId: true, lessonId: true, locale: true } });
    const input = await loadBankInput(bank.lessonId, bank.locale);
    if (!input.topics.length) throw new Error('The lesson has no topics.');
    const raw = await jsonWithModel('main', buildDrillBankPrompt(input, DRILL_PER_TOPIC + EXAM_PER_TOPIC), rawBankSchema, BANK_MAX_TOKENS, meter);
    const { items, dropped } = validateBankItems(raw.items, {
      lessonTopics: input.topics,
      locale: bank.locale,
      sources: input.sources.map((s) => s.text),
      drillPerTopic: DRILL_PER_TOPIC,
      maxPerTopic: DRILL_PER_TOPIC + EXAM_PER_TOPIC,
    });
    if (Object.keys(dropped).length) console.info('[courseMentor/drillBank] dropped questions', bankId, dropped);
    if (items.length < MIN_ITEMS) throw new Error(`Only ${items.length} usable questions.`);
    await prisma.$transaction(async (tx) => {
      const still = await tx.mentorQuestionBank.updateMany({
        where: { id: bankId, status: 'GENERATING', startedAt: claimedAt },
        data: { status: 'READY', generatedAt: new Date(), error: null },
      });
      if (still.count !== 1) throw new Error('CLAIM_LOST');
      await tx.mentorQuestionItem.createMany({
        data: items.map((item) => ({
          bankId,
          courseId: bank.courseId,
          lessonId: bank.lessonId,
          topic: item.topic,
          type: item.type,
          content: item.content as unknown as Prisma.InputJsonValue,
          answerKey: item.answerKey as unknown as Prisma.InputJsonValue,
          explanation: item.explanation,
          sourceExcerpt: item.sourceExcerpt,
          difficulty: item.difficulty,
          examOnly: item.examOnly,
          contentHash: item.contentHash,
        })),
        skipDuplicates: true,
      });
    });
  } catch (err) {
    const message = (err as Error).message ?? 'unknown error';
    if (message === 'CLAIM_LOST') return; // the writer who took over owns the row now
    console.warn('[courseMentor/drillBank] bank failed', bankId, message);
    await prisma.mentorQuestionBank
      .updateMany({ where: { id: bankId, status: 'GENERATING', startedAt: claimedAt }, data: { status: 'FAILED', error: message.slice(0, 500) } })
      .catch(() => undefined);
  }
}

/**
 * The lesson changed (teacher edit, accepted improvement): its questions may test the old wording. Called inside the
 * transaction that changes the lesson. Questions are retired, not deleted, so answers given to them stay in the history.
 */
export async function markLessonBankStale(tx: Prisma.TransactionClient, lessonId: string): Promise<void> {
  await tx.mentorQuestionItem.updateMany({ where: { lessonId, status: 'ACTIVE' }, data: { status: 'RETIRED' } });
  await tx.mentorQuestionBank.updateMany({ where: { lessonId }, data: { status: 'STALE', tries: 0, startedAt: new Date(0), error: null } });
  await tx.mentorDrillCard.updateMany({ where: { openedAt: { not: null }, item: { lessonId } }, data: { openedAt: null } });
}
