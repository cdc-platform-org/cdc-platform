/**
 * Office Tutor question log: every question with how it was answered (curated | cache | model | none),
 * token counts for the cost view, and the learner's thumbs up/down. The daily free limit counts this
 * table (model answers only — curated and cached answers are free), so it survives restarts and
 * holds across instances. Admin views over this table live in ./adminStats.ts.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { OfficeTutorSource } from '../../schemas/officeTutorSchemas';

export type AnswerSource = 'curated' | 'cache' | 'model' | 'none';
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

/** Model answers this user got today (UTC) — the number the daily free limit is checked against. */
export function modelAnswersToday(userId: string): Promise<number> {
  return prisma.officeTutorQuestionLog.count({ where: { userId, answerSource: 'model', createdAt: { gte: startOfUtcDay() } } });
}

/** Platform-wide main-model (gpt-4o) answers today, for OfficeTutorSettings.mainDailyCap. */
export function mainModelAnswersToday(): Promise<number> {
  return prisma.officeTutorQuestionLog.count({ where: { answerSource: 'model', model: 'main', createdAt: { gte: startOfUtcDay() } } });
}

/** Thumbs up/down on one's own answer. false = no such log entry for this user. */
export async function rateAnswer(userId: string, logId: string, rating: 1 | -1): Promise<boolean> {
  const r = await prisma.officeTutorQuestionLog.updateMany({ where: { id: logId, userId }, data: { rating } });
  return r.count > 0;
}
