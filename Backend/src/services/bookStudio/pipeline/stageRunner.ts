/**
 * Book Studio — runs ONE model-backed step under the cost guard (plan §4, §9H).
 * Exports: InvalidOutputError, runJsonStage.
 *
 * Order of events for every paid call (the contract the cost guard enforces):
 *   1. costGuard reserves the estimate (module switch, project/module/daily/monthly caps) — if refused, nothing is called;
 *   2. the model is called; the real cost is computed from reported tokens and the reservation is settled at that cost;
 *   3. the JSON is parsed with a Zod schema (+ optional language guard): a bad answer is a BILLED, failed attempt, never a
 *      half-saved chapter; the step is retried up to `maxAttempts` as a NEW attempt (its own reservation);
 *   4. every attempt leaves a StudioStageRun row (language, prompt version + hash, tokens, cost, outcome).
 * A call that never reached the provider (nothing billed) releases its reservation (NotChargedError); anything else stays billed.
 */
import { ZodType } from 'zod';
import { prisma } from '../../../lib/prisma';
import { CostCapError, CostGuard, NotChargedError } from '../cost/costGuard';
import { getCostGuard } from '../cost/prismaCostStore';
import { BuiltPrompt } from './prompts';
import { actualTextCostUsd, estimateTextCostUsd } from './estimates';
import { azureTextModel, ModelCallError, TextModel } from './modelClient';

const STALE_RESERVATION_MS = 30 * 60 * 1000;

export class InvalidOutputError extends Error {
  constructor(message: string) { super(message); this.name = 'InvalidOutputError'; }
}

export interface JsonStageArgs<T> {
  projectId: string;
  language: 'EN' | 'KA';
  stage: string;
  itemKey?: string;
  prompt: BuiltPrompt;
  schema: ZodType<T>;
  maxOutputTokens: number;
  temperature?: number;
  maxAttempts?: number;
  /** Extra check after the schema (e.g. the KA language guard). Throw to reject the answer. */
  validate?: (value: T) => void;
  model?: TextModel;
  guard?: CostGuard;
}

export async function runJsonStage<T>(a: JsonStageArgs<T>): Promise<{ value: T; costUsd: number; attempts: number }> {
  const model = a.model ?? azureTextModel;
  const guard = a.guard ?? getCostGuard();
  const itemKey = a.itemKey ?? '';
  const maxAttempts = a.maxAttempts ?? 2;
  const estimateUsd = estimateTextCostUsd({ promptChars: a.prompt.text.length, language: a.language, maxOutputTokens: a.maxOutputTokens });
  let spent = 0;
  let lastError: Error | null = null;
  // Reservations orphaned by a crash/restart are settled at their estimate (assumed billed) so they cannot block or hide spend.
  await guard.settleStale(STALE_RESERVATION_MS).catch(() => 0);

  for (let n = 1; n <= maxAttempts; n += 1) {
    // The attempt number comes from the COST LEDGER (a reservation exists from the moment reserve() returns), not from run rows
    // (written only after the call). A crash mid-call must not make every later try collide with the orphaned reservation.
    const last = await prisma.studioCostEvent.aggregate({ where: { projectId: a.projectId, module: 'book-engine', stage: a.stage, itemKey }, _max: { attempt: true } });
    const attempt = (last._max.attempt ?? 0) + 1;
    let tokens = { promptTokens: 0, completionTokens: 0 };
    let costUsd = 0;
    let status = 'OK';
    let errorText: string | null = null;
    try {
      const value = await guard.guarded({ projectId: a.projectId, module: 'book-engine', stage: a.stage, itemKey, attempt, estimateUsd }, async (r) => {
        let res;
        try {
          res = await model.complete(a.prompt.text, { maxOutputTokens: a.maxOutputTokens, temperature: a.temperature ?? 0.7 });
        } catch (err) {
          const usage = err instanceof ModelCallError ? err.usage : { promptTokens: 0, completionTokens: 0 };
          tokens = usage;
          if (usage.promptTokens + usage.completionTokens === 0) {
            // Provably never sent (not configured / refused): release. Anything else (timeout, reset, 5xx) may have been generated
            // and billed: rethrow so guarded() keeps the estimate on the books, and record that on the run row.
            if (err instanceof ModelCallError && err.notSent) throw new NotChargedError(err.message);
            costUsd = estimateUsd;
            throw err;
          }
          costUsd = actualTextCostUsd(usage.promptTokens, usage.completionTokens);
          await r.settle(costUsd, { note: 'call failed after billing' });
          throw err;
        }
        tokens = { promptTokens: res.promptTokens, completionTokens: res.completionTokens };
        // No usage reported: assume the worst case rather than record $0 for a paid call.
        costUsd = res.promptTokens + res.completionTokens > 0 ? actualTextCostUsd(res.promptTokens, res.completionTokens) : estimateUsd;
        await r.settle(costUsd);
        let parsed: unknown;
        try { parsed = JSON.parse(res.text); } catch { throw new InvalidOutputError('The model did not return valid JSON.'); }
        const checked = a.schema.safeParse(parsed);
        if (!checked.success) throw new InvalidOutputError(`The model output did not match the schema: ${checked.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
        if (a.validate) {
          try { a.validate(checked.data); } catch (err) { throw new InvalidOutputError(err instanceof Error ? err.message : 'output rejected'); }
        }
        return { result: checked.data, actualUsd: costUsd };
      });
      spent += costUsd;
      await prisma.studioStageRun.create({ data: { projectId: a.projectId, stage: a.stage, itemKey, attempt, language: a.prompt.language, promptVersion: a.prompt.version, promptHash: a.prompt.hash, status, promptTokens: tokens.promptTokens, completionTokens: tokens.completionTokens, costUsd } });
      return { value, costUsd: spent, attempts: n };
    } catch (err) {
      // A cost-cap refusal never reached the model: surface it unchanged (the admin sees which cap), no run row, no retry.
      spent += costUsd;
      if (err instanceof CostCapError) throw err;
      lastError = err instanceof Error ? err : new Error('stage failed');
      status = err instanceof InvalidOutputError ? 'INVALID_OUTPUT' : err instanceof NotChargedError ? 'NOT_CHARGED' : 'FAILED';
      errorText = lastError.message.slice(0, 300);
      await prisma.studioStageRun.create({ data: { projectId: a.projectId, stage: a.stage, itemKey, attempt, language: a.prompt.language, promptVersion: a.prompt.version, promptHash: a.prompt.hash, status, promptTokens: tokens.promptTokens, completionTokens: tokens.completionTokens, costUsd, error: errorText } });
      if (!(err instanceof InvalidOutputError)) throw err; // only a bad answer is worth another paid try
    }
  }
  throw lastError ?? new InvalidOutputError('stage failed');
}
