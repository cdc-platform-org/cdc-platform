/**
 * Free skill diagnostic, goal flow - cost protection of the public AI endpoint (in memory, single instance like middleware/rateLimit.ts).
 * Exports: GOAL_CACHE_TTL_MS, normaliseGoal, goalCacheKey, readGoalCache, writeGoalCache, budgetAddress, takeGoalGeneration, refundGoalGeneration,
 * goalDailyCeiling, goalPerIpDaily, resetGoalLimits.
 *
 * Three layers, cheapest first: (1) a short cache of finished question sets per goal + language (a repeated or popular goal costs nothing, and an
 * UNSUITABLE verdict is remembered too, so nonsense typed twice is one model call); (2) a per-address DAILY budget of real model generation
 * attempts (cache hits do not use it); (3) a global DAILY ceiling of those attempts that turns into a 503 instead of an open-ended bill.
 * The cache key is the exact text the model is shown (up to letter case): a goal and a look-alike of it never share an entry, because whatever
 * the model produces for one is served to everyone who types the other.
 * Both budgets are read from the environment on every call, so the owner can tighten them with a setting change and tests can lower them:
 *   SKILL_DIAGNOSTIC_GOAL_DAILY_PER_IP        default 12
 *   SKILL_DIAGNOSTIC_GOAL_DAILY_GENERATIONS   default 1000
 * The hourly per-address request limiter sits in the route (middleware/rateLimit).
 */
import { createHash } from 'crypto';
import type { DiagnosticLang } from '../../data/skillDiagnostic';
import { cleanGoal } from '../../schemas/skillDiagnosticGoalSchemas';
import type { GoalDraft } from './goalQuestions';

export const GOAL_CACHE_TTL_MS = 30 * 60 * 1000;
const GOAL_CACHE_MAX_ENTRIES = 300;

const positive = (value: string | undefined, fallback: number): number => (Number(value) > 0 ? Number(value) : fallback);
export const goalDailyCeiling = (): number => positive(process.env.SKILL_DIAGNOSTIC_GOAL_DAILY_GENERATIONS, 1000);
export const goalPerIpDaily = (): number => positive(process.env.SKILL_DIAGNOSTIC_GOAL_DAILY_PER_IP, 12);

/**
 * The text the model is shown, in lower case. Only case and spacing are ignored: "C++", "C#" and "C" are three goals, and characters the visitor
 * cannot see are already gone (cleanGoal), so two goals share a cache entry only when the model reads the same words.
 */
export const normaliseGoal = (goal: string): string => cleanGoal(goal).toLowerCase();

export const goalCacheKey = (goal: string, lang: DiagnosticLang): string => `${lang}:${createHash('sha256').update(normaliseGoal(goal)).digest('hex').slice(0, 32)}`;

export type GoalCacheValue = GoalDraft | 'UNSUITABLE';
const cache = new Map<string, { at: number; value: GoalCacheValue }>();

export function readGoalCache(key: string, now = Date.now()): GoalCacheValue | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (now - entry.at >= GOAL_CACHE_TTL_MS) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

export function writeGoalCache(key: string, value: GoalCacheValue, now = Date.now()): void {
  cache.delete(key); // re-insert so the Map order stays oldest-first
  while (cache.size >= GOAL_CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: now, value });
}

let budget = { day: '', total: 0, perIp: new Map<string, number>() };

/**
 * The address a budget is counted for. An IPv6 visitor controls a whole /64, so the first four groups are the bucket (rotating addresses inside
 * it buys nothing); an IPv4-mapped IPv6 address and an "ip:port" form (some proxies append the client port) count as the plain IPv4 address.
 * Anything that does not parse is counted as it is.
 */
export function budgetAddress(raw: string): string {
  let ip = raw.trim();
  const bracket = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracket) ip = bracket[1];
  ip = ip.replace(/^::ffff:/i, '');
  const v4 = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(':') || ip.split('::').length > 2) return ip;
  const [head, tail = ''] = ip.split('::');
  const first = head ? head.split(':') : [];
  const last = tail ? tail.split(':') : [];
  const groups = ip.includes('::') ? [...first, ...Array<string>(Math.max(0, 8 - first.length - last.length)).fill('0'), ...last] : first;
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/i.test(group))) return ip;
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

/**
 * Takes one real-generation unit for this address, or says which limit stopped it. Nothing is taken when a limit is hit, so a refused
 * request never eats the budget.
 */
export function takeGoalGeneration(ip: string, now = Date.now()): 'ok' | 'IP_DAILY' | 'GLOBAL' {
  const day = new Date(now).toISOString().slice(0, 10);
  if (budget.day !== day) budget = { day, total: 0, perIp: new Map() };
  if (budget.total >= goalDailyCeiling()) return 'GLOBAL';
  const address = budgetAddress(ip);
  const used = budget.perIp.get(address) ?? 0;
  if (used >= goalPerIpDaily()) return 'IP_DAILY';
  budget.total += 1;
  budget.perIp.set(address, used + 1);
  return 'ok';
}

/** Gives one unit back (today's budget only): the provider refused the attempt, so nothing was generated and nobody should pay for it. */
export function refundGoalGeneration(ip: string, now = Date.now()): void {
  if (budget.day !== new Date(now).toISOString().slice(0, 10)) return;
  const address = budgetAddress(ip);
  const used = budget.perIp.get(address) ?? 0;
  if (used === 0) return;
  budget.perIp.set(address, used - 1);
  budget.total = Math.max(0, budget.total - 1);
}

/** Test hook: forgets the cache and the daily counters. */
export function resetGoalLimits(): void {
  cache.clear();
  budget = { day: '', total: 0, perIp: new Map() };
}
