/**
 * Book Studio — Prisma implementation of the cost ledger store, plus the limits loader.
 * Exports: prismaCostStore, loadCostLimits, getCostGuard.
 *
 * Reservations are serialised with a transaction-scoped Postgres advisory lock (one global key: the studio's
 * daily/monthly caps span every project, so per-project locks would not be enough). Limits come from the
 * singleton StudioSettings row merged over MODULE_DEFAULTS and from the project row.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { MODULE_DEFAULTS, STUDIO_MODULE_KEYS, StudioModuleKey } from '../modules';
import { getStudioSettings } from '../settings';
import { CostEventRecord, CostGuard, CostLimits, CostStore, CostTx, createCostGuard } from './costGuard';

// Two-key form: Postgres keeps (classId, objectId) locks in a different key space from the single-bigint locks other
// features take with hashtext(...), so a hash collision elsewhere can never make cost reservations wait.
const COST_LOCK_CLASS = 7_274;
const COST_LOCK_OBJECT = 1;

type Db = Prisma.TransactionClient;

function toRecord(row: {
  id: string; projectId: string; module: string; stage: string; itemKey: string; attempt: number;
  status: 'RESERVED' | 'SETTLED' | 'RELEASED'; estimatedUsd: number; actualUsd: number | null; createdAt: Date;
}): CostEventRecord {
  return { ...row, module: row.module as StudioModuleKey };
}

function txFor(db: Db): CostTx {
  return {
    async findByKey(key) {
      const row = await db.studioCostEvent.findUnique({
        where: { projectId_module_stage_itemKey_attempt: { projectId: key.projectId, module: key.module, stage: key.stage, itemKey: key.itemKey, attempt: key.attempt } },
      });
      return row ? toRecord(row) : null;
    },
    async sumSpend(filter) {
      const where: Prisma.StudioCostEventWhereInput = { status: { in: ['RESERVED', 'SETTLED'] } };
      if (filter.since) where.createdAt = { gte: filter.since };
      if (filter.projectId) where.projectId = filter.projectId;
      if (filter.module) where.module = filter.module;
      const rows = await db.studioCostEvent.findMany({ where, select: { estimatedUsd: true, actualUsd: true } });
      return rows.reduce((sum, r) => sum + (r.actualUsd ?? r.estimatedUsd), 0);
    },
    async insert(row) {
      const created = await db.studioCostEvent.create({
        data: {
          projectId: row.projectId, module: row.module, stage: row.stage, itemKey: row.itemKey, attempt: row.attempt,
          estimatedUsd: row.estimatedUsd, model: row.model, createdAt: row.createdAt,
        },
      });
      return toRecord(created);
    },
    async reopen(id, estimatedUsd) {
      return toRecord(await db.studioCostEvent.update({ where: { id }, data: { status: 'RESERVED', estimatedUsd, actualUsd: null, settledAt: null, createdAt: new Date() } }));
    },
    async settle(id, patch) {
      return toRecord(await db.studioCostEvent.update({
        where: { id },
        data: { status: 'SETTLED', actualUsd: patch.actualUsd, model: patch.model, tokensIn: patch.tokensIn, tokensOut: patch.tokensOut, images: patch.images, note: patch.note, settledAt: new Date() },
      }));
    },
    async release(id, note) {
      // Guarded: never turn real (SETTLED) spend into RELEASED.
      await db.studioCostEvent.updateMany({ where: { id, status: 'RESERVED' }, data: { status: 'RELEASED', note, settledAt: new Date() } });
    },
    async settleStale(cutoff) {
      const stale = await db.studioCostEvent.findMany({ where: { status: 'RESERVED', createdAt: { lt: cutoff } }, select: { id: true, estimatedUsd: true } });
      for (const row of stale) {
        await db.studioCostEvent.updateMany({
          where: { id: row.id, status: 'RESERVED' },
          data: { status: 'SETTLED', actualUsd: row.estimatedUsd, note: 'stale reservation, assumed billed at estimate', settledAt: new Date() },
        });
      }
      return stale.length;
    },
  };
}

export const prismaCostStore: CostStore = {
  transaction(fn) {
    return prisma.$transaction(async (db) => {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(${COST_LOCK_CLASS}::int, ${COST_LOCK_OBJECT}::int)`;
      return fn(txFor(db));
    });
  },
};

export async function loadCostLimits(projectId: string): Promise<CostLimits> {
  const [settings, project] = await Promise.all([
    getStudioSettings(),
    prisma.studioProject.findUnique({ where: { id: projectId }, select: { status: true, spendCapUsd: true, language: true, modules: true } }),
  ]);
  if (!project) throw new Error(`studio project not found: ${projectId}`);
  const selected = new Set(Array.isArray(project.modules) ? (project.modules as unknown[]).filter((m): m is string => typeof m === 'string') : []);
  // Georgian books cost ~2x the tokens (plan §9A.6): the Book Engine's per-project cap scales with the KA/EN default ratio.
  const kaScale = project.language === 'KA' && settings.projectCapEnUsd > 0 ? settings.projectCapKaUsd / settings.projectCapEnUsd : 1;
  const modules = Object.fromEntries(
    STUDIO_MODULE_KEYS.map((key) => [
      key,
      {
        // A module must be on globally AND selected for this project.
        enabled: settings.modules[key].enabled && selected.has(key),
        capUsd: key === 'book-engine' ? settings.modules[key].capUsd * kaScale : settings.modules[key].capUsd,
      },
    ]),
  ) as CostLimits['modules'];
  return {
    dailyCapUsd: settings.dailyCapUsd,
    monthlyCapUsd: settings.monthlyCapUsd,
    projectCapUsd: project.spendCapUsd,
    projectActive: project.status === 'ACTIVE' || project.status === 'DRAFT',
    modules,
  };
}

let guard: CostGuard | null = null;
/** The one guard every studio module imports. */
export function getCostGuard(): CostGuard {
  guard ??= createCostGuard({ store: prismaCostStore, getLimits: loadCostLimits });
  return guard;
}

export { MODULE_DEFAULTS };
