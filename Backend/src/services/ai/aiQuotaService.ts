/**
 * AI effort tiers (auto / fast / deep) for the Aia chat, with a per-user rolling-window quota on
 * "deep" and a soft fallback: a deep request past its limit is answered by the fast tier - never a
 * 429 - and the response metadata says so (`fallbackApplied`, `requestedTier`, `usedTier`, `resetAt`).
 * 100% deterministic: no model call decides the tier (classifyMessage is plain pattern matching).
 *
 *   fast - the cheap deployment (gateway "mini"), no quota of its own here: always available, it is the fallback.
 *          The per-user daily practice-round ledger (languageTeacher/meteredLlm.ts) still caps every model call.
 *   deep - the strong deployment (gateway "main"), at most `deepLimit` requests per user in a rolling window.
 *   auto - short / simple message -> fast; code, a stack trace, an analysis request or a long message -> deep
 *          while the quota lasts, otherwise fast (no fallback notice: that is what "auto" promises).
 *
 * Exports: EFFORT_TIERS, EffortTier, ResolvedTier, TierStatus, EffortMeta, EffortDecision, QuotaStore,
 * classifyMessage, computeWindow, resolveEffort, getEffortStatus, prismaQuotaStore.
 *
 * Storage: one row per deep request in the existing `ai_generation_logs` table (module
 * `effort:deep:<userId>`, which is indexed; createdAt = the request time), so no migration is needed.
 * Rows that left the window are pruned on the next successful reservation. Limits and thresholds:
 * config/aiEffortTiers.ts. Used by services/aiaDemo/aiaDemoService.ts (/api/aia-demo); the picker is
 * Frontend src/components/aiaDemo/EffortTierPicker.tsx.
 */
import { prisma } from '../../lib/prisma';
import { EFFORT_TIERS, EffortConfig, EffortTier, loadEffortConfig } from '../../config/aiEffortTiers';
import { GatewayConfig, buildGatewayConfig } from '../aiGateway/config';

export { EFFORT_TIERS };
export type { EffortTier };
export type ResolvedTier = Exclude<EffortTier, 'auto'>;

/** One row of the status list the picker shows. `null` = not limited / not known. */
export interface TierStatus {
  tier: EffortTier;
  available: boolean;
  remaining: number | null;
  limit: number | null;
  /** ISO time the next deep slot frees up; only while the tier is exhausted. */
  resetAt: string | null;
}

/** What the response tells the browser about the tier that really answered. */
export interface EffortMeta {
  requestedTier: EffortTier;
  usedTier: ResolvedTier;
  /** The user explicitly asked for deep, its quota was used up, and fast answered instead. */
  fallbackApplied: boolean;
  resetAt: string | null;
}

export interface EffortDecision {
  meta: EffortMeta;
  /** Azure deployment for callTextModel's `deployment` option (undefined = the default deployment). */
  deployment: string | undefined;
  /** Gives the deep slot back; call it when the model call failed (nothing was delivered). Never throws. */
  release: () => Promise<void>;
}

export interface QuotaRow {
  id: string;
  at: Date;
}

/** Persistence of deep requests; the Prisma one is the default, tests pass an in-memory one. */
export interface QuotaStore {
  add(key: string, at: Date): Promise<string>;
  /** Rows strictly newer than `since`. */
  listSince(key: string, since: Date): Promise<QuotaRow[]>;
  remove(id: string): Promise<void>;
  /** Drops rows at or before `before`. */
  prune(key: string, before: Date): Promise<void>;
}

export interface EffortDeps {
  store?: QuotaStore;
  config?: EffortConfig;
  now?: Date;
  deploymentFor?: (tier: ResolvedTier) => string | undefined;
}

const deepKey = (userId: string) => `effort:deep:${userId}`;
const noRelease = async () => undefined;
const logError = (what: string) => (err: unknown) => console.error(`[aiQuota] ${what}:`, err instanceof Error ? err.message : err);

let cachedConfig: EffortConfig | null = null;
const effortConfig = (): EffortConfig => (cachedConfig ??= loadEffortConfig());

let cachedGateway: GatewayConfig | null = null;
function defaultDeploymentFor(tier: ResolvedTier): string | undefined {
  cachedGateway ??= buildGatewayConfig();
  return (tier === 'deep' ? cachedGateway.main.deployment : cachedGateway.mini.deployment) || undefined;
}

// ---------------------------------------------------------------------------------------------
// The deterministic "auto" router
// ---------------------------------------------------------------------------------------------

// Code: fenced blocks, operators that do not occur in prose, declarations, tags, SQL, statements in braces.
const CODE_SIGNS: RegExp[] = [
  /```/,
  /=>|===|!==|&&|\|\|/,
  /<\/?[a-z][a-z0-9-]*(\s[^<>]*)?>/i,
  /\b(function|def|func|fn)\s+\w+\s*\(/,
  /\b(const|let|var)\s+\w+\s*=/,
  /\bselect\b[\s\S]+\bfrom\b/i,
  /#include\s*<|console\.log\(|System\.out\.|\bprint\(/,
  /\{[^{}]*;[^{}]*\}/,
];
const STACK_TRACE = /Traceback \(most recent call last\)|\bat [\w.$<>]+ \([^()]*:\d+:\d+\)|\b\w*(Error|Exception):\s/;
// Explicit requests for analysis, in the nine site languages (substrings, lower case). Kept short on purpose:
// a miss only means the fast tier answers, and the user can always pick "deep" by hand.
const ANALYSIS_WORDS = [
  'ანალიზ', 'შეადარ', 'შედარებ', 'დეტალურად', 'ნაბიჯ-ნაბიჯ', 'ნაბიჯ ნაბიჯ', 'დაასაბუთ',
  'analy', 'analiz', 'anális', 'анализ', 'аналіз', 'վերլուծ',
  'compar', 'vergleich', 'порівня', 'karşılaştır', 'müqayisə', 'համեմատ',
  'step by step', 'step-by-step', 'in detail', 'in depth', 'pros and cons', 'trade-off', 'tradeoff', 'debug', 'refactor',
  'schritt für schritt', 'étape par étape', 'paso a paso', 'adım adım', 'addım-addım', 'крок за кроком',
];
const MULTILINE_DEEP = 6;

/** Which tier "auto" wants for a message. Pure: the same text always gets the same answer. */
export function classifyMessage(message: string, config: Pick<EffortConfig, 'autoDeepMinChars'> = effortConfig()): ResolvedTier {
  const text = message.trim();
  if (!text) return 'fast';
  if (text.length >= config.autoDeepMinChars) return 'deep';
  if (text.split('\n').length >= MULTILINE_DEEP) return 'deep';
  if (STACK_TRACE.test(text) || CODE_SIGNS.some((re) => re.test(text))) return 'deep';
  const lower = text.toLowerCase();
  return ANALYSIS_WORDS.some((word) => lower.includes(word)) ? 'deep' : 'fast';
}

// ---------------------------------------------------------------------------------------------
// The rolling window
// ---------------------------------------------------------------------------------------------

export interface WindowState {
  used: number;
  remaining: number;
  available: boolean;
  resetAt: string | null;
}

/**
 * How much of the window is used at `now`. A request counts while `at > now - windowMs`, so it stops
 * counting at exactly `at + windowMs` - which is therefore the instant its slot is free again.
 * Exhausted with exactly `deepLimit` requests: resetAt = oldest request + windowMs. With more (the
 * limit was lowered meanwhile) a slot frees only when `used - deepLimit + 1` requests have left, i.e.
 * at the (used - deepLimit)-th oldest + windowMs.
 */
export function computeWindow(timestamps: Date[], now: Date, config: Pick<EffortConfig, 'deepLimit' | 'windowMs'>): WindowState {
  const since = now.getTime() - config.windowMs;
  const inWindow = timestamps.map((t) => t.getTime()).filter((t) => t > since).sort((a, b) => a - b);
  const used = inWindow.length;
  if (config.deepLimit <= 0) return { used, remaining: 0, available: false, resetAt: null };
  if (used < config.deepLimit) return { used, remaining: config.deepLimit - used, available: true, resetAt: null };
  return { used, remaining: 0, available: false, resetAt: new Date(inWindow[used - config.deepLimit] + config.windowMs).toISOString() };
}

const byTimeThenId = (a: QuotaRow, b: QuotaRow) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

type Reservation = { ok: true; release: () => Promise<void> } | { ok: false; resetAt: string | null };

async function reserveDeep(store: QuotaStore, userId: string, now: Date, config: EffortConfig): Promise<Reservation> {
  if (config.deepLimit <= 0) return { ok: false, resetAt: null };
  const key = deepKey(userId);
  const since = new Date(now.getTime() - config.windowMs);

  // An exhausted window needs no write at all.
  const before = computeWindow((await store.listSince(key, since)).map((r) => r.at), now, config);
  if (!before.available) return { ok: false, resetAt: before.resetAt };

  // Insert first, then check our own place in the window: of two concurrent requests for the last
  // slot exactly one ranks inside the limit and the other removes its row again. No lock, no lost update.
  const id = await store.add(key, now);
  const rows = (await store.listSince(key, since)).sort(byTimeThenId);
  const position = rows.findIndex((r) => r.id === id);
  if (position === -1 || position >= config.deepLimit) {
    await store.remove(id).catch(logError('could not remove an over-limit reservation'));
    const others = rows.filter((r) => r.id !== id).map((r) => r.at);
    return { ok: false, resetAt: computeWindow(others, now, config).resetAt };
  }

  // Rows that left the window are of no further use; dropping them keeps the per-user scan tiny.
  void store.prune(key, since).catch(logError('prune failed'));
  let released = false;
  return {
    ok: true,
    release: async () => {
      if (released) return;
      released = true;
      await store.remove(id).catch(logError('could not release a deep slot'));
    },
  };
}

/**
 * Picks the tier for one model call and, for deep, takes a slot of the window. Never throws for a
 * quota reason: an exhausted (or unreadable) deep quota answers with the fast tier.
 */
export async function resolveEffort(input: { userId: string; requested?: EffortTier; message: string }, deps: EffortDeps = {}): Promise<EffortDecision> {
  const config = deps.config ?? effortConfig();
  const store = deps.store ?? prismaQuotaStore;
  const now = deps.now ?? new Date();
  const deploymentFor = deps.deploymentFor ?? defaultDeploymentFor;
  const requested: EffortTier = input.requested ?? 'auto';
  const wanted: ResolvedTier = requested === 'auto' ? classifyMessage(input.message, config) : requested;

  const decide = (usedTier: ResolvedTier, resetAt: string | null, release: () => Promise<void> = noRelease): EffortDecision => ({
    meta: { requestedTier: requested, usedTier, fallbackApplied: requested === 'deep' && usedTier === 'fast', resetAt },
    deployment: deploymentFor(usedTier),
    release,
  });

  if (wanted === 'fast') return decide('fast', null);
  let reservation: Reservation;
  try {
    reservation = await reserveDeep(store, input.userId, now, config);
  } catch (err) {
    // The quota cannot be read: the cheap tier answers (cost stays bounded, the chat keeps working).
    logError('deep quota check failed, answering with the fast tier')(err);
    return decide('fast', null);
  }
  return reservation.ok ? decide('deep', null, reservation.release) : decide('fast', reservation.resetAt);
}

/** The status list for the picker: auto and fast are always open, deep shows its window. */
export async function getEffortStatus(userId: string, deps: Omit<EffortDeps, 'deploymentFor'> = {}): Promise<TierStatus[]> {
  const config = deps.config ?? effortConfig();
  const store = deps.store ?? prismaQuotaStore;
  const now = deps.now ?? new Date();
  const open = (tier: EffortTier): TierStatus => ({ tier, available: true, remaining: null, limit: null, resetAt: null });

  let deep: TierStatus;
  if (config.deepLimit <= 0) {
    deep = { tier: 'deep', available: false, remaining: 0, limit: 0, resetAt: null };
  } else {
    try {
      const rows = await store.listSince(deepKey(userId), new Date(now.getTime() - config.windowMs));
      const w = computeWindow(rows.map((r) => r.at), now, config);
      deep = { tier: 'deep', available: w.available, remaining: w.remaining, limit: config.deepLimit, resetAt: w.resetAt };
    } catch (err) {
      // Unknown is shown as open: the request itself still enforces the quota (and falls back softly).
      logError('could not read the deep quota')(err);
      deep = { tier: 'deep', available: true, remaining: null, limit: config.deepLimit, resetAt: null };
    }
  }
  return [open('auto'), open('fast'), deep];
}

export const prismaQuotaStore: QuotaStore = {
  async add(key, at) {
    const row = await prisma.aiGenerationLog.create({ data: { module: key, status: 'success', createdAt: at }, select: { id: true } });
    return row.id;
  },
  async listSince(key, since) {
    const rows = await prisma.aiGenerationLog.findMany({
      where: { module: key, createdAt: { gt: since } },
      select: { id: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => ({ id: r.id, at: r.createdAt }));
  },
  async remove(id) {
    await prisma.aiGenerationLog.deleteMany({ where: { id } });
  },
  async prune(key, before) {
    await prisma.aiGenerationLog.deleteMany({ where: { module: key, createdAt: { lte: before } } });
  },
};
