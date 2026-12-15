/**
 * Book Studio — cost guard: reserve before every paid call, settle after it (plan §8.2, §9H).
 * Exports: CostCapCode, CostCapError, CostLimits, CostEventRecord, CostTx, CostStore, ReserveRequest,
 * Reservation, CostGuard, createCostGuard, startOfUtcDay, startOfUtcMonth.
 *
 * Every paid API call (text, image, speech, video) in the studio MUST go through costGuard.reserve() or
 * costGuard.guarded(): it checks the module switch, the project cap, the per-module cap, the daily cap
 * ($50/day default, admin-configurable) and the monthly cap against RESERVED + SETTLED spend, then records
 * the estimate before the call is made. A retry with the same (project, module, stage, itemKey, attempt)
 * returns the same reservation instead of counting twice.
 *
 * This file is pure logic over a CostStore interface (Prisma in production — see prismaCostStore.ts — and an
 * in-memory store in the tests), so the cap rules are unit-tested without a database. The store must run
 * `transaction` serialised, so two parallel reservations can never both squeeze under the same cap.
 */
import type { StudioModuleKey } from '../modules';

export type CostCapCode =
  | 'INVALID_ESTIMATE'
  | 'ALREADY_RESERVED'
  | 'MODULE_DISABLED'
  | 'PROJECT_NOT_ACTIVE'
  | 'PROJECT_CAP'
  | 'MODULE_CAP'
  | 'DAILY_CAP'
  | 'MONTHLY_CAP';

export class CostCapError extends Error {
  constructor(
    public readonly code: CostCapCode,
    message: string,
    public readonly limitUsd: number | null = null,
    public readonly spentUsd: number | null = null,
    public readonly estimateUsd: number | null = null,
  ) {
    super(message);
    this.name = 'CostCapError';
  }
}

/** The ceilings that apply to one project right now (loaded from StudioSettings + the project row). */
export interface CostLimits {
  dailyCapUsd: number;
  monthlyCapUsd: number;
  projectCapUsd: number;
  projectActive: boolean;
  modules: Record<StudioModuleKey, { enabled: boolean; capUsd: number }>;
}

export interface CostEventRecord {
  id: string;
  projectId: string;
  module: StudioModuleKey;
  stage: string;
  itemKey: string;
  attempt: number;
  status: 'RESERVED' | 'SETTLED' | 'RELEASED';
  estimatedUsd: number;
  actualUsd: number | null;
  createdAt: Date;
}

export interface CostTx {
  findByKey(key: Pick<CostEventRecord, 'projectId' | 'module' | 'stage' | 'itemKey' | 'attempt'>): Promise<CostEventRecord | null>;
  /** Sum of (actualUsd ?? estimatedUsd) over RESERVED and SETTLED rows matching the filter. */
  sumSpend(filter: { since?: Date; projectId?: string; module?: StudioModuleKey }): Promise<number>;
  insert(row: Omit<CostEventRecord, 'id' | 'status' | 'actualUsd'> & { model?: string }): Promise<CostEventRecord>;
  /** Re-open a RELEASED row for a new attempt of the same key. */
  reopen(id: string, estimatedUsd: number): Promise<CostEventRecord>;
  settle(id: string, patch: { actualUsd: number; model?: string; tokensIn?: number; tokensOut?: number; images?: number; note?: string }): Promise<CostEventRecord>;
  /** Only a still-RESERVED row can be released; a SETTLED row is real spend and is never undone. */
  release(id: string, note?: string): Promise<void>;
  /**
   * Crash recovery: RESERVED rows older than the cutoff are SETTLED at their estimate (we cannot know whether the paid
   * call happened, so the safe assumption for a spend cap is "it was billed"). Returns how many.
   */
  settleStale(cutoff: Date): Promise<number>;
}

export interface CostStore {
  /** Runs fn with a lock so concurrent reservations are serialised. */
  transaction<T>(fn: (tx: CostTx) => Promise<T>): Promise<T>;
}

export interface ReserveRequest {
  projectId: string;
  module: StudioModuleKey;
  stage: string;
  itemKey?: string;
  attempt?: number;
  estimateUsd: number;
  model?: string;
}

/**
 * Throw this from a guarded() callback when the paid call was NEVER made or was refused before billing (validation
 * failed, provider returned 4xx before work). Any other error is assumed to have been billed at the estimate.
 */
export class NotChargedError extends Error {
  readonly notCharged = true;
  constructor(message: string) {
    super(message);
    this.name = 'NotChargedError';
  }
}

export interface Reservation {
  id: string;
  /** True when this call returned an already-existing reservation (idempotent retry). */
  reused: boolean;
  settle(actualUsd: number, meta?: { model?: string; tokensIn?: number; tokensOut?: number; images?: number; note?: string }): Promise<{ overrunUsd: number }>;
  release(note?: string): Promise<void>;
}

export interface CostGuard {
  reserve(req: ReserveRequest): Promise<Reservation>;
  /**
   * reserve → run → settle. `fn` returns the measured cost. If `fn` throws, the hold is released only for a
   * NotChargedError; any other error is billed at the estimate (the call may already have been charged).
   */
  guarded<T>(req: ReserveRequest, fn: (r: Reservation) => Promise<{ result: T; actualUsd: number; meta?: Parameters<Reservation['settle']>[1] }>): Promise<T>;
  /** Settles reservations older than `olderThanMs` at their estimate (assumed billed). Returns how many. */
  settleStale(olderThanMs: number): Promise<number>;
}

const EPS = 1e-9;

export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function startOfUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function createCostGuard(deps: {
  store: CostStore;
  getLimits: (projectId: string) => Promise<CostLimits>;
  now?: () => Date;
}): CostGuard {
  const now = deps.now ?? (() => new Date());

  async function reserve(req: ReserveRequest): Promise<Reservation> {
    const estimate = req.estimateUsd;
    if (!Number.isFinite(estimate) || estimate < 0) {
      throw new CostCapError('INVALID_ESTIMATE', `estimate must be a non-negative number (got ${estimate})`, null, null, null);
    }
    const key = { projectId: req.projectId, module: req.module, stage: req.stage, itemKey: req.itemKey ?? '', attempt: req.attempt ?? 1 };
    const limits = await deps.getLimits(req.projectId);

    const { row, reused } = await deps.store.transaction(async (tx) => {
      const existing = await tx.findByKey(key);
      if (existing && existing.status !== 'RELEASED') return { row: existing, reused: true };

      const moduleLimit = limits.modules[req.module];
      if (!moduleLimit?.enabled) throw new CostCapError('MODULE_DISABLED', `module "${req.module}" is switched off`);
      if (!limits.projectActive) throw new CostCapError('PROJECT_NOT_ACTIVE', 'project is archived or paused');

      const t = now();
      const [projectSpent, moduleSpent, daySpent, monthSpent] = await Promise.all([
        tx.sumSpend({ projectId: req.projectId }),
        tx.sumSpend({ projectId: req.projectId, module: req.module }),
        tx.sumSpend({ since: startOfUtcDay(t) }),
        tx.sumSpend({ since: startOfUtcMonth(t) }),
      ]);
      // Narrowest scope first so the admin sees the most specific reason.
      if (projectSpent + estimate > limits.projectCapUsd + EPS) {
        throw new CostCapError('PROJECT_CAP', 'project spend cap reached', limits.projectCapUsd, projectSpent, estimate);
      }
      if (moduleSpent + estimate > moduleLimit.capUsd + EPS) {
        throw new CostCapError('MODULE_CAP', `"${req.module}" module cap reached`, moduleLimit.capUsd, moduleSpent, estimate);
      }
      if (daySpent + estimate > limits.dailyCapUsd + EPS) {
        throw new CostCapError('DAILY_CAP', 'daily studio cap reached', limits.dailyCapUsd, daySpent, estimate);
      }
      if (monthSpent + estimate > limits.monthlyCapUsd + EPS) {
        throw new CostCapError('MONTHLY_CAP', 'monthly studio cap reached', limits.monthlyCapUsd, monthSpent, estimate);
      }
      const created = existing
        ? await tx.reopen(existing.id, estimate)
        : await tx.insert({ ...key, estimatedUsd: estimate, createdAt: t, model: req.model });
      return { row: created, reused: false };
    });

    // A reservation is "open" only while its row is RESERVED. A reused SETTLED row is real spend: this handle can
    // neither settle nor release it again (the A0 correctness review found release() could erase settled spend).
    let open = row.status === 'RESERVED';
    return {
      id: row.id,
      reused,
      async settle(actualUsd, meta) {
        if (!Number.isFinite(actualUsd) || actualUsd < 0) throw new Error('actualUsd must be a non-negative number');
        if (!open) return { overrunUsd: 0 };
        open = false;
        await deps.store.transaction((tx) => tx.settle(row.id, { actualUsd, ...meta }));
        // A paid call cannot be un-made: an overrun is recorded and bites at the NEXT reserve().
        return { overrunUsd: Math.max(0, actualUsd - row.estimatedUsd) };
      },
      async release(note) {
        if (!open) return;
        open = false;
        await deps.store.transaction((tx) => tx.release(row.id, note));
      },
    };
  }

  return {
    reserve,
    async guarded(req, fn) {
      const reservation = await reserve(req);
      if (reservation.reused) {
        // Same key already reserved/settled: the paid work was (or is being) done — never run it twice.
        throw new CostCapError('ALREADY_RESERVED', `reservation for ${req.module}/${req.stage} already exists (retry with a new attempt number)`);
      }
      let outcome: Awaited<ReturnType<typeof fn>>;
      try {
        outcome = await fn(reservation);
      } catch (err) {
        const message = err instanceof Error ? err.message.slice(0, 200) : 'failed';
        if ((err as { notCharged?: unknown } | null)?.notCharged === true) await reservation.release(message);
        // Anything else may have happened AFTER the provider billed (timeout, post-processing error): count the
        // estimate so the daily cap cannot be dodged by throwing. settle() is a no-op if fn already settled.
        else await reservation.settle(req.estimateUsd, { note: `failed after call, billed at estimate: ${message}` });
        throw err;
      }
      // Outside the try on purpose: once the paid call has returned, its cost is real and must be recorded,
      // never released because the bookkeeping step failed.
      await reservation.settle(outcome.actualUsd, outcome.meta);
      return outcome.result;
    },
    settleStale(olderThanMs) {
      const cutoff = new Date(now().getTime() - olderThanMs);
      return deps.store.transaction((tx) => tx.settleStale(cutoff));
    },
  };
}
