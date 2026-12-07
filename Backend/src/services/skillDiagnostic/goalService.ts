/**
 * Free skill diagnostic, goal flow - the two operations behind POST /goal/start and /goal/submit.
 * Exports: GoalStartResult, startGoalDiagnostic, submitGoalDiagnostic.
 *
 * start: cache hit -> no model call and no budget; same goal already being generated for someone else -> wait for that one call; otherwise check
 * that the AI is configured, take one generation unit (per-address daily + global daily, goalLimits.ts), ask the model (goalQuestions.ts: a second
 * attempt after an unusable answer takes a second unit), cache the draft, and hand out a fresh shuffle in a fresh sealed token (goalSession.ts).
 * A failed generation is never cached; a unit is given back when the provider itself refused the attempt (429 / 503: nothing was generated).
 * submit: open the token, score, return the report; null for a token that does not open. Nothing about the visitor is stored.
 */
import { isAiAgentConfigured } from '../ai/aiAgentService';
import type { DiagnosticLang } from '../../data/skillDiagnostic';
import { GoalDiagnosticError, GoalDraft, generateGoalDraft } from './goalQuestions';
import { cleanGoal } from '../../schemas/skillDiagnosticGoalSchemas';
import { goalCacheKey, readGoalCache, refundGoalGeneration, takeGoalGeneration, writeGoalCache } from './goalLimits';
import { PublicGoalQuestion, readGoalSession, startGoalSession } from './goalSession';
import { GoalReport, scoreGoalAnswers } from './goalScoring';

export interface GoalStartResult {
  kind: 'goal';
  goal: string;
  lang: DiagnosticLang;
  token: string;
  questions: PublicGoalQuestion[];
}

const unsuitable = () => new GoalDiagnosticError(422, 'This goal does not look like something we can build a test for. Please describe what you want to learn in a few words.', 'GOAL_NOT_SUITABLE');
// One model call per distinct goal at a time: a second visitor with the same goal waits for it instead of paying for another.
const inFlight = new Map<string, Promise<GoalDraft>>();

async function draftFor(goal: string, lang: DiagnosticLang, ip: string): Promise<GoalDraft> {
  const key = goalCacheKey(goal, lang);
  const cached = readGoalCache(key);
  if (cached === 'UNSUITABLE') throw unsuitable();
  if (cached) return cached;
  const pending = inFlight.get(key);
  if (pending) return pending;

  if (!isAiAgentConfigured()) throw new GoalDiagnosticError(503, 'The personal test is not available right now. You can build your syllabus without it.', 'AI_UNAVAILABLE');
  const verdict = takeGoalGeneration(ip);
  if (verdict === 'IP_DAILY') throw new GoalDiagnosticError(429, 'You have reached today\'s limit of personal tests from this address. Please try again tomorrow, or build your syllabus without the test.', 'IP_DAILY_LIMIT');
  if (verdict === 'GLOBAL') throw new GoalDiagnosticError(503, 'The personal test is very busy today. Please try again later, or build your syllabus without it.', 'DAILY_CEILING');

  const generation = generateGoalDraft(goal, lang, () => takeGoalGeneration(ip) === 'ok').then(
    (draft) => {
      writeGoalCache(key, draft);
      return draft;
    },
    (err) => {
      if (err instanceof GoalDiagnosticError && err.code === 'GOAL_NOT_SUITABLE') writeGoalCache(key, 'UNSUITABLE');
      // A provider outage must not eat anyone's budget: the attempt that was refused generated nothing, so its unit goes back.
      if (err instanceof GoalDiagnosticError && err.code === 'AI_BUSY') refundGoalGeneration(ip);
      throw err;
    }
  );
  inFlight.set(key, generation);
  try {
    return await generation;
  } finally {
    inFlight.delete(key);
  }
}

/** `lang` is ka or en. The goal is cleaned again here (idempotent), so the text that is cached under, shown to the model and echoed back is always the same one. */
export async function startGoalDiagnostic(input: { goal: string; lang: DiagnosticLang; ip: string }): Promise<GoalStartResult> {
  const goal = cleanGoal(input.goal);
  const draft = await draftFor(goal, input.lang, input.ip);
  const { token, questions } = startGoalSession(draft, goal, input.lang);
  return { kind: 'goal', goal, lang: input.lang, token, questions };
}

export function submitGoalDiagnostic(token: string, answers: Record<string, unknown>): GoalReport | null {
  const session = readGoalSession(token);
  return session ? scoreGoalAnswers(session, answers) : null;
}
