/**
 * Aia demo — one conversation turn and one "ask Aia about this module" answer.
 * Exports: DemoScene, TurnInput, TurnResult, runTurn, askModule, hasForbiddenClaims.
 *
 * Voice and text go through the same closed-test channels as the language
 * teacher (Azure OpenAI text, Azure Speech in/out; no Simli): every model call is
 * ONE metered practice round in the per-user daily ledger (languageTeacher/
 * meteredLlm.ts), a limit hit is a 429 the browser reacts to, and nothing is
 * stored - the browser keeps the conversation and the canvas, the server
 * re-validates both on every call (canvas.ts).
 *
 * The two scripted stage buttons ("Who is Aia", "free dialogue") make no model
 * call at all. The design scene goes through the model like a normal turn, with
 * a scripted fallback ONLY if the model is unavailable, so the presentation never
 * ends on an error screen (the response says `fallback: true`).
 */
import { z } from 'zod';
import { findForbiddenCopy } from '../../config/courseCopyStandards';
import { callTextModel } from '../ai/aiAgentService';
import { LanguageTeacherError } from '../languageTeacher/exerciseSchemas';
import { meteredLlm } from '../languageTeacher/meteredLlm';
import { Canvas, PublicCanvas, canvasSchema, emptyCanvas, toPublicCanvas } from './canvas';
import { DemoTurn, architectPrompt, moduleAskPrompt, parseModelJson } from './prompts';
import { DESIGN_FALLBACK, DESIGN_GUEST_MESSAGE, FREE_SCRIPT, WHO_SCRIPT } from './scripts';

export type DemoScene = 'who' | 'design' | 'free';

export interface TurnInput {
  message: string;
  history: DemoTurn[];
  canvas: Canvas | null;
  scene?: DemoScene;
}

export interface TurnResult {
  say: string;
  canvas: PublicCanvas;
  /** The guest's line shown in the subtitles when the server supplied it (design scene). */
  guestLine: string | null;
  /** True for fixed copy (no model call). */
  scripted: boolean;
  /** True when the design scene could not reach the model and the prepared scenario was used. */
  fallback: boolean;
}

const sayText = z
  .string()
  .transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, 700))
  .pipe(z.string().min(1));
const turnReplySchema = z.object({ say: sayText, canvas: canvasSchema });
const moduleReplySchema = z.object({ answer: z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, 600)).pipe(z.string().min(1)) });

// Prices and free periods are not decided (courseCopyStandards.ts): a model answer that states one is rejected.
const PRICE_LIKE = /\d\s?(?:₾|\$|€|£|ლარ|GEL|USD|EUR)|(?:₾|\$|€|£)\s?\d/i;
export function hasForbiddenClaims(text: string): string[] {
  return [...findForbiddenCopy(text), ...(PRICE_LIKE.test(text) ? ['price'] : [])];
}

type Checked<T> = { ok: true; value: T } | { ok: false; problem: string };

/**
 * One metered round, up to two model attempts: the second one tells the model what was wrong
 * (malformed JSON, wrong shape, a price claim). Tokens of both attempts are booked.
 */
async function askMetered<T>(
  userId: string,
  build: (correction?: string) => string,
  check: (parsed: unknown) => Checked<T>,
  maxOutputTokens: number
): Promise<T> {
  return meteredLlm(userId, async (onUsage) => {
    let correction: string | undefined;
    for (let attempt = 1; attempt <= 2; attempt++) {
      let raw: string;
      try {
        raw = await callTextModel(build(correction), 0.6, undefined, { maxOutputTokens, timeoutMs: 45_000, onUsage });
      } catch (err) {
        console.error('[aiaDemo] model call failed:', err instanceof Error ? err.message : err);
        throw new LanguageTeacherError('Aia cannot answer right now. Please try again in a moment.', 503);
      }
      let parsed: unknown;
      try {
        parsed = parseModelJson(raw);
      } catch {
        correction = 'it was not valid JSON';
        continue;
      }
      const checked = check(parsed);
      if (checked.ok) return checked.value;
      correction = checked.problem;
    }
    throw new LanguageTeacherError('Aia: the AI returned an unexpected answer.');
  });
}

function checkTurn(parsed: unknown): Checked<{ say: string; canvas: Canvas }> {
  const result = turnReplySchema.safeParse(parsed);
  if (!result.success) return { ok: false, problem: 'it did not match the required JSON shape' };
  if (hasForbiddenClaims(JSON.stringify(result.data)).length > 0) return { ok: false, problem: 'it stated a price, offer or free period, which you must never do' };
  return { ok: true, value: result.data };
}

const publicTurn = (say: string, canvas: Canvas, extra: Partial<TurnResult> = {}): TurnResult => ({
  say,
  canvas: toPublicCanvas(canvas),
  guestLine: null,
  scripted: false,
  fallback: false,
  ...extra,
});

export async function runTurn(userId: string, input: TurnInput): Promise<TurnResult> {
  if (input.scene === 'who') return publicTurn(WHO_SCRIPT, input.canvas ?? emptyCanvas(), { scripted: true });
  if (input.scene === 'free') return publicTurn(FREE_SCRIPT, input.canvas ?? emptyCanvas(), { scripted: true });

  const design = input.scene === 'design';
  const message = design ? DESIGN_GUEST_MESSAGE : input.message;
  const history = design ? [] : input.history;
  const canvas = design ? null : input.canvas;

  try {
    const reply = await askMetered(userId, (correction) => architectPrompt({ history, message, canvas, correction }), checkTurn, 2600);
    return publicTurn(reply.say, reply.canvas, { guestLine: design ? message : null });
  } catch (err) {
    // Only a model failure on the design scene is covered; a daily limit (LimitError) still reaches the browser.
    if (design && err instanceof LanguageTeacherError) {
      return publicTurn(DESIGN_FALLBACK.say, DESIGN_FALLBACK.canvas, { guestLine: message, fallback: true });
    }
    throw err;
  }
}

export interface ModuleQuestion {
  moduleTitle: string;
  resourceTitle: string;
  practice: string;
  goal: string | null;
  question: string;
}

export async function askModule(userId: string, input: ModuleQuestion): Promise<{ answer: string }> {
  const check = (parsed: unknown): Checked<{ answer: string }> => {
    const result = moduleReplySchema.safeParse(parsed);
    if (!result.success) return { ok: false, problem: 'it did not match the required JSON shape' };
    if (hasForbiddenClaims(result.data.answer).length > 0) return { ok: false, problem: 'it stated a price, offer or free period, which you must never do' };
    return { ok: true, value: result.data };
  };
  return askMetered(userId, (correction) => `${moduleAskPrompt(input)}${correction ? `\n\nYour previous answer was rejected: ${correction}. Fix exactly that.` : ''}`, check, 500);
}
