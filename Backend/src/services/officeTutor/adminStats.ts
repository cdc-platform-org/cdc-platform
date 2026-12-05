/**
 * Read-only views for the admin page /admin/office-tutor: question log with filters, and usage +
 * estimated AI cost per day (token counts from the log × list prices in config/aiCostBudget.ts —
 * an estimate; the Azure invoice is the truth).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { costMicroUsd, USD_TO_GEL } from '../../config/aiCostBudget';
import { startOfUtcDay } from './questionLog';

export type QuestionFilter = 'attention' | 'unanswered' | 'down' | 'up' | 'all';
const PAGE_SIZE = 50;

export async function listQuestions(filter: QuestionFilter, app: string | undefined, page: number) {
  const where: Prisma.OfficeTutorQuestionLogWhereInput = { ...(app ? { app } : {}) };
  if (filter === 'unanswered') where.answerSource = { in: ['none', 'error'] };
  if (filter === 'down') where.rating = -1;
  if (filter === 'up') where.rating = 1;
  // "Needs attention": thumbs-down and unanswered first — the questions worth a curated answer.
  if (filter === 'attention') where.OR = [{ rating: -1 }, { answerSource: { in: ['none', 'error'] } }, { answer: '...' }];
  const [total, rows] = await Promise.all([
    prisma.officeTutorQuestionLog.count({ where }),
    prisma.officeTutorQuestionLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        app: true,
        lang: true,
        question: true,
        answer: true,
        answerSource: true,
        model: true,
        rating: true,
        citations: true,
        createdAt: true,
        user: { select: { email: true } },
      },
    }),
  ]);
  return {
    total,
    page,
    pageSize: PAGE_SIZE,
    items: rows.map((r) => ({ ...r, userEmail: r.user?.email ?? null, user: undefined, createdAt: r.createdAt.toISOString() })),
  };
}

export interface UsageDay {
  day: string;
  questions: number;
  modelAnswers: number;
  curated: number;
  cached: number;
  limited: number;
  errors: number;
  thumbsUp: number;
  thumbsDown: number;
  costGel: number;
}

/** Last `days` UTC days, newest first. */
export async function usageByDay(days = 30): Promise<{ days: UsageDay[]; totalCostGel: number }> {
  const since = new Date(startOfUtcDay().getTime() - (days - 1) * 86_400_000);
  const rows = await prisma.officeTutorQuestionLog.findMany({
    where: { createdAt: { gte: since } },
    select: { createdAt: true, answerSource: true, model: true, inputTokens: true, outputTokens: true, rating: true },
  });
  const map = new Map<string, UsageDay & { micro: number }>();
  for (let i = 0; i < days; i++) {
    const day = new Date(since.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    map.set(day, { day, questions: 0, modelAnswers: 0, curated: 0, cached: 0, limited: 0, errors: 0, thumbsUp: 0, thumbsDown: 0, costGel: 0, micro: 0 });
  }
  for (const r of rows) {
    const d = map.get(r.createdAt.toISOString().slice(0, 10));
    if (!d) continue;
    d.questions++;
    if (r.answerSource === 'model') d.modelAnswers++;
    if (r.answerSource === 'curated') d.curated++;
    if (r.answerSource === 'cache') d.cached++;
    if (r.answerSource === 'none') d.limited++;
    if (r.answerSource === 'error') d.errors++;
    if (r.rating === 1) d.thumbsUp++;
    if (r.rating === -1) d.thumbsDown++;
    if (r.inputTokens || r.outputTokens) d.micro += costMicroUsd(r.model === 'main' ? 'main' : 'mini', r.inputTokens ?? 0, r.outputTokens ?? 0);
  }
  const out = [...map.values()].reverse().map(({ micro, ...d }) => ({ ...d, costGel: Math.round((micro / 1_000_000) * USD_TO_GEL * 1000) / 1000 }));
  return { days: out, totalCostGel: Math.round(out.reduce((s, d) => s + d.costGel, 0) * 1000) / 1000 };
}

export async function listDocs(take = 500) {
  return prisma.officeTutorDoc.findMany({
    orderBy: { title: 'asc' },
    take,
    select: { id: true, source: true, sourceUrl: true, app: true, title: true, license: true, chunkCount: true, fetchedAt: true },
  });
}
