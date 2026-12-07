/**
 * Free skill diagnostic, goal flow - cost protection of the public AI endpoint (in memory, single instance like middleware/rateLimit.ts).
 * Exports: GOAL_CACHE_TTL_MS, normaliseGoal, goalCacheKey, readGoalCache, writeGoalCache, takeGoalGeneration, goalDailyCeiling, goalPerIpDaily, resetGoalLimits.
 *
 * Three layers, cheapest first: (1) a short cache of finished question sets per normalised goal + language (a repeated or popular goal costs
 * nothing, and an UNSUITABLE verdict is remembered too, so nonsense typed twice is one model call); (2) a per-address DAILY budget of real model
 * generations (cache hits do not use it); (3) a global DAILY ceiling of real generations that turns into a 503 instead of an open-ended bill.
 * Both budgets are read from the environment on every call, so the owner can tighten them with a setting change and tests can lower them:
 *   SKILL_DIAGNOSTIC_GOAL_DAILY_PER_IP        default 12
 *   SKILL_DIAGNOSTIC_GOAL_DAILY_GENERATIONS   default 1000
 * The hourly per-address request limiter sits in the route (middleware/rateLimit).
 */
import { createHash } from 'crypto';
import type { DiagnosticLang } from '../../data/skillDiagnostic';
import type { GoalDraft } from './goalQuestions';

export const GOAL_CACHE_TTL_MS = 30 * 60 * 1000;
const GOAL_CACHE_MAX_ENTRIES = 300;

const positive = (value: string | undefined, fallback: number): number => (Number(value) > 0 ? Number(value) : fallback);
export const goalDailyCeiling = (): number => positive(process.env.SKILL_DIAGNOSTIC_GOAL_DAILY_GENERATIONS, 1000);
export const goalPerIpDaily = (): number => positive(process.env.SKILL_DIAGNOSTIC_GOAL_DAILY_PER_IP, 12);

/** Same goal in different case, spacing or punctuation -> same string (letters and digits of every script are kept). */
export const normaliseGoal = (goal: string): string => goal.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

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
 * Takes one real-generation unit for this address, or says which limit stopped it. Nothing is taken when a limit is hit, so a refused
 * request never eats the budget.
 */
export function takeGoalGeneration(ip: string, now = Date.now()): 'ok' | 'IP_DAILY' | 'GLOBAL' {
  const day = new Date(now).toISOString().slice(0, 10);
  if (budget.day !== day) budget = { day, total: 0, perIp: new Map() };
  if (budget.total >= goalDailyCeiling()) return 'GLOBAL';
  const used = budget.perIp.get(ip) ?? 0;
  if (used >= goalPerIpDaily()) return 'IP_DAILY';
  budget.total += 1;
  budget.perIp.set(ip, used + 1);
  return 'ok';
}

/** Test hook: forgets the cache and the daily counters. */
export function resetGoalLimits(): void {
  cache.clear();
  budget = { day: '', total: 0, perIp: new Map() };
}
