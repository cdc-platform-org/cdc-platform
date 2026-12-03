/**
 * Office Tutor question log: every question with how it was answered (curated | cache | model | none),
 * token counts for the cost view, and the learner's thumbs up/down. The daily free limit counts this
 * table (model answers only — curated and cached answers are free), so it survives restarts and
 * holds across instances. Admin views over this table live in ./adminStats.ts.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { OfficeTutorSource } from '../../schemas/officeTutorSchemas';

/** pending = a model answer reserved and in progress; error = the model call failed (not counted). */
export type AnswerSource = 'curated' | 'cache' | 'model' | 'none' | 'pending' | 'error';
const COUNTED: AnswerSource[] = ['model', 'pending'];
export type ModelTier = 'mini' | 'main';

export const startOfUtcDay = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export interface LogInput {
  userId: string;
  app: string;
  lang: string;
  question: string;
  answer: string | null;
  answerSource: AnswerSource;
  curatedId?: string | null;
  citations?: OfficeTutorSource[];
  /** pricing tier of the model that answered (the cost view prices by tier). */
  model?: ModelTier | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
}

export async function logQuestion(input: LogInput): Promise<string> {
  const row = await prisma.officeTutorQuestionLog.create({
    data: {
      userId: input.userId,
      app: input.app,
      lang: input.lang,
      question: input.question.slice(0, 600),
      answer: input.answer?.slice(0, 4000) ?? null,
      answerSource: input.answerSource,
      curatedId: input.curatedId ?? null,
      citations: input.citations?.length ? (input.citations as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      model: input.model ?? null,
      inputTokens: input.inputTokens ?? null,
      outputTokens: input.outputTokens ?? null,
    },
    select: { id: true },
  });
  return row.id;
}

/** Model answers this user got (or is getting) today (UTC) — what the daily free limit counts. */
export function modelAnswersToday(userId: string): Promise<number> {
  return prisma.officeTutorQuestionLog.count({ where: { userId, answerSource: { in: COUNTED }, createdAt: { gte: startOfUtcDay() } } });
}

/** Platform-wide main-model (gpt-4o) answers today, for OfficeTutorSettings.mainDailyCap. */
export function mainModelAnswersToday(): Promise<number> {
  return prisma.officeTutorQuestionLog.count({ where: { answerSource: { in: COUNTED }, model: 'main', createdAt: { gte: startOfUtcDay() } } });
}

export type Reservation = { ok: true; logId: string; tier: ModelTier; used: number } | { ok: false };

/**
 * Atomically checks the learner's daily limit and the platform main-model cap and writes a 'pending'
 * row that counts at once — parallel questions cannot all pass a check made before any of them is
 * logged. Transaction-scoped advisory locks (one per learner, one for the main cap) serialise the
 * check+insert only; the model call itself runs outside. wantsMain: the caller's preference.
 */
export async function reserveModelAnswer(
  input: Omit<LogInput, 'answer' | 'answerSource' | 'model'>,
  limit: number,
  wantsMain: boolean,
  mainDailyCap: number,
): Promise<Reservation> {
  const since = startOfUtcDay();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`office-tutor:user:${input.userId}`}))`;
    const used = await tx.officeTutorQuestionLog.count({ where: { userId: input.userId, answerSource: { in: COUNTED }, createdAt: { gte: since } } });
    if (used >= limit) return { ok: false } as const;
    let tier: ModelTier = 'mini';
    if (wantsMain) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('office-tutor:main-cap'))`;
      const main = await tx.officeTutorQuestionLog.count({ where: { answerSource: { in: COUNTED }, model: 'main', createdAt: { gte: since } } });
      if (main < mainDailyCap) tier = 'main';
    }
    const row = await tx.officeTutorQuestionLog.create({
      data: { userId: input.userId, app: input.app, lang: input.lang, question: input.question.slice(0, 600), answerSource: 'pending', model: tier },
      select: { id: true },
    });
    return { ok: true, logId: row.id, tier, used: used + 1 } as const;
  });
}

/** Completes a reservation with the model's answer and token counts. */
export async function completeModelAnswer(logId: string, answer: string, citations: OfficeTutorSource[] | undefined, inputTokens: number | null, outputTokens: number | null): Promise<void> {
  await prisma.officeTutorQuestionLog.update({
    where: { id: logId },
    data: {
      answer: answer.slice(0, 4000),
      answerSource: 'model',
      citations: citations?.length ? (citations as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      inputTokens,
      outputTokens,
    },
  });
}

/** The model call failed: release the reservation (not counted) but keep the question visible to admins. */
export async function failModelAnswer(logId: string): Promise<void> {
  await prisma.officeTutorQuestionLog.update({ where: { id: logId }, data: { answerSource: 'error' } }).catch(() => {});
}

/** Thumbs up/down on one's own answer. false = no such log entry for this user. */
export async function rateAnswer(userId: string, logId: string, rating: 1 | -1): Promise<boolean> {
  const r = await prisma.officeTutorQuestionLog.updateMany({ where: { id: logId, userId }, data: { rating } });
  return r.count > 0;
}
