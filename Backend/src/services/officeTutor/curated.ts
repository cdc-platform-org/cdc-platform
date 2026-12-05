/**
 * Curated answers: written or approved by an admin (often from a question in the log), served before
 * any model call when a learner's question is close enough (token overlap). Free and consistent:
 * the admin decides the exact wording for the common questions.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { OFFICE_TUTOR_LIMITS } from '../../config/officeTutor';
import { tokenize } from '../courseMentorAgent/retrieval';
import type { ShowMeStep } from '../../schemas/officeTutorSchemas';

/** Lowercase, drop punctuation, collapse spaces — "How do I SUM?" and "how do i sum" are equal. */
export function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Words that carry no meaning for matching ("how do I", "როგორ").
const STOP = new Set(['how', 'do', 'to', 'the', 'in', 'a', 'an', 'is', 'what', 'can', 'my', 'of', 'and', 'or', 'როგორ', 'რა', 'და', 'ან', 'არის', 'როგორც', 'მინდა', 'შემიძლია']);
const keyTerms = (q: string) => new Set(tokenize(normalizeQuestion(q)).filter((t) => !STOP.has(t)));

/** Jaccard overlap of key terms, 0..1. */
export function questionSimilarity(a: string, b: string): number {
  const x = keyTerms(a);
  const y = keyTerms(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const t of x) if (y.has(t)) inter++;
  return inter / (x.size + y.size - inter);
}

export interface CuratedView {
  id: string;
  app: string;
  question: string;
  answerKa: string;
  answerEn: string;
  showMe: ShowMeStep[] | null;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

const view = (r: Prisma.OfficeTutorCuratedAnswerGetPayload<object>): CuratedView => ({
  id: r.id,
  app: r.app,
  question: r.question,
  answerKa: r.answerKa,
  answerEn: r.answerEn,
  showMe: (r.showMe as ShowMeStep[] | null) ?? null,
  approved: r.approved,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

let cache: { at: number; rows: CuratedView[] } | null = null;
export const clearCuratedCache = () => {
  cache = null;
};

async function approvedRows(): Promise<CuratedView[]> {
  if (cache && Date.now() - cache.at < 120_000) return cache.rows;
  const rows = await prisma.officeTutorCuratedAnswer.findMany({ where: { approved: true }, orderBy: { updatedAt: 'desc' }, take: 2000 });
  cache = { at: Date.now(), rows: rows.map(view) };
  return cache.rows;
}

/** Best approved curated answer for this app (or app "other"), if similar enough. */
export async function findCurated(app: string, question: string): Promise<CuratedView | null> {
  const rows = await approvedRows();
  const norm = normalizeQuestion(question);
  let best: { row: CuratedView; sim: number } | null = null;
  for (const row of rows) {
    if (row.app !== app && row.app !== 'other') continue;
    const sim = normalizeQuestion(row.question) === norm ? 1 : questionSimilarity(row.question, question);
    if (sim >= OFFICE_TUTOR_LIMITS.curatedMinSimilarity && (!best || sim > best.sim)) best = { row, sim };
  }
  return best?.row ?? null;
}

export interface CuratedInput {
  app: string;
  question: string;
  answerKa: string;
  answerEn: string;
  showMe?: ShowMeStep[] | null;
  approved?: boolean;
  sourceLogId?: string | null;
}

export async function listCurated(): Promise<CuratedView[]> {
  const rows = await prisma.officeTutorCuratedAnswer.findMany({ orderBy: { updatedAt: 'desc' }, take: 500 });
  return rows.map(view);
}

export async function createCurated(input: CuratedInput, createdById: string): Promise<CuratedView> {
  const row = await prisma.officeTutorCuratedAnswer.create({
    data: {
      app: input.app,
      question: input.question,
      questionNorm: normalizeQuestion(input.question),
      answerKa: input.answerKa,
      answerEn: input.answerEn,
      showMe: input.showMe?.length ? (input.showMe as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
      approved: input.approved ?? true,
      createdById,
      sourceLogId: input.sourceLogId ?? null,
    },
  });
  clearCuratedCache();
  return view(row);
}

export async function updateCurated(id: string, input: Partial<CuratedInput>): Promise<CuratedView | null> {
  const exists = await prisma.officeTutorCuratedAnswer.findUnique({ where: { id }, select: { id: true } });
  if (!exists) return null;
  const row = await prisma.officeTutorCuratedAnswer.update({
    where: { id },
    data: {
      ...(input.app !== undefined ? { app: input.app } : {}),
      ...(input.question !== undefined ? { question: input.question, questionNorm: normalizeQuestion(input.question) } : {}),
      ...(input.answerKa !== undefined ? { answerKa: input.answerKa } : {}),
      ...(input.answerEn !== undefined ? { answerEn: input.answerEn } : {}),
      ...(input.showMe !== undefined ? { showMe: input.showMe?.length ? (input.showMe as unknown as Prisma.InputJsonValue) : Prisma.DbNull } : {}),
      ...(input.approved !== undefined ? { approved: input.approved } : {}),
    },
  });
  clearCuratedCache();
  return view(row);
}

export async function deleteCurated(id: string): Promise<boolean> {
  const r = await prisma.officeTutorCuratedAnswer.deleteMany({ where: { id } });
  clearCuratedCache();
  return r.count > 0;
}
