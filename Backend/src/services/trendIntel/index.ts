/**
 * Daily trend & bestseller intelligence — collects the day's signals (our
 * store, Etsy API, Pinterest Trends, seasonal calendar), has gpt-4o write
 * the brief and stores both, once per UTC day.
 * Exports: runDailyTrends, runDailyTrendsIfDue, getLatestBrief, getDayRow,
 * pickTrend, utcDay, TrendCollectors, DailyBrief, DailyTrend.
 *
 * Idempotent: TrendBriefDaily.day is unique and claimed before any spend,
 * so overlapping hourly ticks (or two instances) never double up. A failed
 * day is retried after 3 h; "Refresh now" (force) redoes today's brief.
 * Sources: ./sources/* · brief schema + prompt: ./brief.ts · calendar:
 * ./calendar.ts · admin API: routes/admin/adminStudioPipeline.ts (/trends) ·
 * consumers: productAgent/themes.ts, studioPipeline/plan.ts.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { performanceFeedback } from '../cmo/analytics';
import { RunCost } from '../productAgent/ai';
import { AgentCategoryKey } from '../productAgent/categories';
import { DailyBrief, DailyTrend, dailyBriefSchema, RawSignals, writeDailyBrief } from './brief';
import { upcomingEvents } from './calendar';
import { collectEtsySignals } from './sources/etsy';
import { collectPinterestSignals } from './sources/pinterest';
import { collectStoreSignals } from './sources/store';

export type { DailyBrief, DailyTrend } from './brief';

const RUNNING_STALE_MS = 30 * 60_000;
const FAILED_RETRY_MS = 3 * 3_600_000;
const BRIEF_MAX_AGE_DAYS = 3;
const RUN_HOUR_UTC = Number(process.env.TREND_INTEL_HOUR_UTC ?? 4);

export const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);

export interface TrendCollectors {
  store: typeof collectStoreSignals;
  etsy: typeof collectEtsySignals;
  pinterest: typeof collectPinterestSignals;
  writeBrief: typeof writeDailyBrief;
}
const DEFAULT_COLLECTORS: TrendCollectors = {
  store: collectStoreSignals,
  etsy: collectEtsySignals,
  pinterest: collectPinterestSignals,
  writeBrief: writeDailyBrief,
};

// Claims today's row. Returns its id, or null with the reason to skip.
async function claimDay(day: string, trigger: 'SCHEDULE' | 'MANUAL', force: boolean): Promise<{ id: string } | { skip: string }> {
  const existing = await prisma.trendBriefDaily.findUnique({ where: { day } });
  if (!existing) {
    try {
      const row = await prisma.trendBriefDaily.create({ data: { day, status: 'RUNNING', trigger } });
      return { id: row.id };
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') return { skip: 'already claimed' };
      throw err;
    }
  }
  const age = Date.now() - existing.updatedAt.getTime();
  if (existing.status === 'RUNNING' && age < RUNNING_STALE_MS) return { skip: 'already running' };
  if (!force && existing.status === 'READY') return { skip: 'already done today' };
  if (!force && (existing.status === 'FAILED' || existing.status === 'DEGRADED') && age < FAILED_RETRY_MS) return { skip: 'failed recently, retry later' };
  // Optimistic re-claim: only one caller wins the update on the old updatedAt.
  const res = await prisma.trendBriefDaily.updateMany({
    where: { id: existing.id, updatedAt: existing.updatedAt },
    data: { status: 'RUNNING', trigger, error: null },
  });
  if (res.count === 0) return { skip: 'already claimed' };
  await prisma.trendSignal.deleteMany({ where: { briefId: existing.id } });
  return { id: existing.id };
}

export async function runDailyTrends(
  opts: { trigger?: 'SCHEDULE' | 'MANUAL'; force?: boolean; now?: Date; collectors?: Partial<TrendCollectors> } = {}
): Promise<{ status: 'ran' | 'skipped' | 'failed'; reason?: string; briefId?: string; costUsd?: number; degraded?: boolean }> {
  const now = opts.now ?? new Date();
  const day = utcDay(now);
  const c = { ...DEFAULT_COLLECTORS, ...opts.collectors };
  const claim = await claimDay(day, opts.trigger ?? 'SCHEDULE', !!opts.force);
  if ('skip' in claim) return { status: 'skipped', reason: claim.skip };
  const briefId = claim.id;
  const cost = new RunCost();
  const errors: Record<string, string> = {};

  let store: RawSignals['store'] = null;
  let storeStatus: 'on' | 'error' = 'on';
  try {
    store = await c.store(now);
  } catch (err) {
    storeStatus = 'error';
    errors.store = err instanceof Error ? err.message : String(err);
  }
  const etsy = await c.etsy(day);
  if (etsy.error) errors.etsy = etsy.error;
  const pinterest = await c.pinterest();
  if (pinterest.error) errors.pinterest = pinterest.error;
  const calendar = upcomingEvents(now, 8);

  const signals: RawSignals = {
    performanceFeedback: await performanceFeedback().catch(() => []),
    day,
    store,
    etsy: etsy.signals,
    pinterest: pinterest.signals,
    calendar,
    sourceStatus: { store: storeStatus, etsy: etsy.status, pinterest: pinterest.status, calendar: 'on' },
  };
  const rows: Prisma.TrendSignalCreateManyInput[] = [
    ...(store ? [{ briefId, source: 'store', data: store as unknown as Prisma.InputJsonValue }] : []),
    ...etsy.signals.map((s) => ({ briefId, source: 'etsy', keyword: s.keyword, data: s as unknown as Prisma.InputJsonValue })),
    ...(pinterest.signals.length ? [{ briefId, source: 'pinterest', data: pinterest.signals as unknown as Prisma.InputJsonValue }] : []),
    { briefId, source: 'calendar', data: calendar as unknown as Prisma.InputJsonValue },
  ];
  await prisma.trendSignal.createMany({ data: rows });
  const sources = { ...signals.sourceStatus, errors } as Prisma.InputJsonValue;

  try {
    const brief = await c.writeBrief(signals, cost);
    // A brief with at least one trend is usable (READY, maybe marked
    // degraded = partial); one with none is DEGRADED: kept with its source
    // signals for the admin, retried like a failed day.
    const status = brief.trends.length ? 'READY' : 'DEGRADED';
    await prisma.trendBriefDaily.update({
      where: { id: briefId },
      data: {
        status,
        brief: brief as unknown as Prisma.InputJsonValue,
        sources,
        costUsd: cost.usd,
        error: status === 'DEGRADED' ? (brief.issues?.slice(0, 3).join('; ') || 'No usable trends in the model answer.').slice(0, 1000) : null,
      },
    });
    console.log(`[trend-intel] ${day} brief ${status}${brief.degraded ? ' (partial)' : ''} (${brief.trends.length} trends, ${brief.droppedTrends ?? 0} dropped, etsy=${etsy.status}, pinterest=${pinterest.status}, $${cost.usd.toFixed(3)})`);
    return { status: 'ran', briefId, costUsd: cost.usd, degraded: !!brief.degraded };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.trendBriefDaily.update({ where: { id: briefId }, data: { status: 'FAILED', sources, costUsd: cost.usd, error: message.slice(0, 1000) } });
    console.error(`[trend-intel] ${day} brief failed:`, message);
    return { status: 'failed', reason: message, briefId, costUsd: cost.usd };
  }
}

/** Hourly tick: runs once per UTC day from TREND_INTEL_HOUR_UTC (default 04:00). */
export async function runDailyTrendsIfDue(now = new Date()) {
  if (process.env.TREND_INTEL_ENABLED === 'false') return { status: 'skipped' as const, reason: 'disabled' };
  if (now.getUTCHours() < RUN_HOUR_UTC) return { status: 'skipped' as const, reason: 'before run hour' };
  return runDailyTrends({ trigger: 'SCHEDULE', now });
}

export async function getDayRow(day = utcDay()) {
  return prisma.trendBriefDaily.findUnique({ where: { day } });
}

/** The newest READY brief, if it is at most 3 days old. */
export async function getLatestBrief(now = new Date()): Promise<{ day: string; brief: DailyBrief; sources: unknown; updatedAt: Date } | null> {
  const row = await prisma.trendBriefDaily.findFirst({ where: { status: 'READY' }, orderBy: { day: 'desc' } });
  if (!row || !row.brief) return null;
  if (now.getTime() - Date.parse(`${row.day}T00:00:00Z`) > BRIEF_MAX_AGE_DAYS * 86_400_000) return null;
  const parsed = dailyBriefSchema.safeParse(row.brief);
  return parsed.success ? { day: row.day, brief: parsed.data, sources: row.sources, updatedAt: row.updatedAt } : null;
}

/**
 * The best-ranked trend from the latest brief, for one category when given
 * (falls back to the overall top trend when the category has none and
 * `anyCategory` is set).
 */
export async function pickTrend(category?: AgentCategoryKey, opts: { anyCategory?: boolean; skipRanks?: number[] } = {}): Promise<(DailyTrend & { day: string }) | null> {
  const latest = await getLatestBrief();
  if (!latest) return null;
  const pool = latest.brief.trends.filter((t) => !opts.skipRanks?.includes(t.rank));
  const match = (category ? pool.find((t) => t.category === category) : undefined) ?? (!category || opts.anyCategory ? pool[0] : undefined);
  return match ? { ...match, day: latest.day } : null;
}
