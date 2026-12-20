/**
 * Aia demo — one conversation turn and one "ask Aia about this module" answer.
 * Exports: DemoScene, TurnInput, TurnResult, ModuleQuestion, runTurn, askModule, hasForbiddenClaims.
 *
 * Voice and text go through the same closed-test channels as the language
 * teacher (Azure OpenAI text, Azure Speech in/out; no Simli): every model call is
 * ONE metered practice round in the per-user daily ledger (languageTeacher/
 * meteredLlm.ts), a limit hit is a 429 the browser reacts to, and nothing is
 * stored - the browser keeps the conversation and the canvas, the server
 * re-validates both on every call (canvas.ts). The model call is Azure-only
 * (`azureOnly`): a failing Azure call never silently moves the conversation to
 * another provider, so the "covered by the Azure credit" promise holds.
 *
 * The TEACHING LANGUAGE (one of the nine site languages, Georgian by default) is part of
 * every request: Aia writes and speaks everything learner-facing in it. In Georgian the
 * two scripted stage buttons ("Who is Aia", "free dialogue") are fixed, reviewed copy
 * with no model call. In another language there is no reviewed copy, so the model
 * writes those scenes too (one round each). The design scene always goes through the
 * model, with a prepared Georgian scenario ONLY if the model is unavailable, so the
 * presentation never ends on an error screen (the response then says `fallback: true`
 * and `language: 'ka'`, which is the language of that text).
 *
 * KNOWLEDGE CHECK: when a course appears on the canvas, services/aiaKnowledge looks its goal
 * up in the platform knowledge base. No material -> the topic is recorded for the admin panel, and
 * with AIA_REQUIRE_KNOWLEDGE=true the guest gets "the base is still being filled" instead of a
 * course (`knowledgeGap: true`, no modules). A course the student already has saved is a follow-up
 * and stays. Off by default; fails open (see knowledgeGate.ts).
 *
 * EFFORT TIER: every model call first picks auto / fast / deep (services/ai/aiQuotaService.ts, deterministic,
 * no extra model call). Deep has a per-user rolling-window quota; past it the fast tier answers and the
 * result's `effort` says so (`fallbackApplied`, `resetAt`) - never an error. A deep slot is taken only when a
 * model call really happens (scripted turns cost nothing) and is given back when that call fails.
 */
import { z } from 'zod';
import { callTextModel } from '../ai/aiAgentService';
import { EffortDecision, EffortMeta, EffortTier, resolveEffort } from '../ai/aiQuotaService';
import { applyKnowledgeGate, retrieveGrounding } from '../aiaKnowledge';
import { getKnowledgeIndex, officialInstallUrlFor } from '../knowledgeBase';
import { LanguageTeacherError } from '../languageTeacher/exerciseSchemas';
import { meteredLlm } from '../languageTeacher/meteredLlm';
import { Canvas, PublicCanvas, canvasSchema, emptyCanvas, toPublicCanvas } from './canvas';
import { findWebAddress, hasForbiddenClaims } from './claims';
import { DemoTurn, SceneBrief, architectPrompt, moduleAskPrompt, parseModelJson } from './prompts';
import { DESIGN_FALLBACK, DESIGN_GUEST_MESSAGE, FREE_SCRIPT, WHO_SCRIPT } from './scripts';

export { hasForbiddenClaims };

export type DemoScene = SceneBrief;

export interface TurnInput {
  message: string;
  history: DemoTurn[];
  canvas: Canvas | null;
  scene?: DemoScene;
  /** Teaching language (site locale code); validated by the route. */
  language: string;
  /** AI effort tier the user picked; "auto" when absent. */
  tier?: EffortTier;
}

export interface TurnResult {
  say: string;
  canvas: PublicCanvas;
  /** The guest's line to show in the subtitles when the stage button supplied it (design scene). */
  guestLine: string | null;
  /** The language the text above is really in: the chosen one, or Georgian for the prepared fallback. */
  language: string;
  /** Fixed copy: no model call, no cost. */
  scripted: boolean;
  /** The prepared design scenario (Georgian) was used because the model was unavailable. */
  fallback: boolean;
  /** The knowledge base has no material on the topic and blocking is on: `say` explains it, the canvas has no modules. */
  knowledgeGap: boolean;
  /** The tier that really answered (null: no model call - scripted copy or the prepared fallback). */
  effort: EffortMeta | null;
}

const clip = (max: number) => z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, max));
const sayText = clip(700).pipe(z.string().min(1));
const turnReplySchema = z.object({ say: sayText, guestLine: clip(300).nullable().catch(null), canvas: canvasSchema });
const moduleReplySchema = z.object({ answer: clip(600).pipe(z.string().min(1)) });

type Checked<T> = { ok: true; value: T } | { ok: false; problem: string };

// The strings a guest will read or hear, one per line (so no rule can match across two fields).
function learnerText(say: string, guestLine: string | null, canvas: Canvas | null): string {
  return [
    say,
    guestLine ?? '',
    ...(canvas?.diagnostic.flatMap((d) => [d.topic, d.note]) ?? []),
    canvas?.profile?.goal ?? '',
    canvas?.profile?.adjacentTool ?? '',
    ...(canvas?.modules.flatMap((m) => [m.title, m.resource.title, m.practice]) ?? []),
  ].join('\n');
}

function wordingProblem(text: string): string | null {
  if (hasForbiddenClaims(text).length > 0) return 'it stated a price, a discount or a free period, which you must never do';
  const address = findWebAddress(text);
  if (address) return `it contained the web address "${address}"; never write web addresses - write a product name without its domain ending`;
  return null;
}

/**
 * One metered round, up to two model attempts: the second one tells the model what was wrong
 * (malformed JSON, wrong shape, a price claim). Tokens of both attempts are booked.
 */
async function askMetered<T>(
  userId: string,
  build: (correction?: string) => string,
  check: (parsed: unknown) => Checked<T>,
  maxOutputTokens: number,
  deployment?: string
): Promise<T> {
  return meteredLlm(userId, async (onUsage) => {
    let correction: string | undefined;
    for (let attempt = 1; attempt <= 2; attempt++) {
      let raw: string;
      try {
        raw = await callTextModel(build(correction), 0.6, undefined, { maxOutputTokens, timeoutMs: 45_000, onUsage, azureOnly: true, deployment });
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

// A failed model call delivered nothing: the deep slot goes back before the error moves on.
async function withEffort<T>(effort: EffortDecision, work: (deployment: string | undefined) => Promise<T>): Promise<T> {
  try {
    return await work(effort.deployment);
  } catch (err) {
    await effort.release();
    throw err;
  }
}

function checkTurn(parsed: unknown): Checked<{ say: string; guestLine: string | null; canvas: Canvas }> {
  const result = turnReplySchema.safeParse(parsed);
  if (!result.success) return { ok: false, problem: 'it did not match the required JSON shape' };
  const problem = wordingProblem(learnerText(result.data.say, result.data.guestLine, result.data.canvas));
  return problem ? { ok: false, problem } : { ok: true, value: result.data };
}

const publicTurn = (say: string, canvas: Canvas, language: string, extra: Partial<TurnResult> = {}): TurnResult => ({
  say,
  canvas: toPublicCanvas(canvas, officialInstallUrlFor),
  guestLine: null,
  language,
  scripted: false,
  fallback: false,
  knowledgeGap: false,
  effort: null,
  ...extra,
});

// A turn that may have produced a NEW course: the knowledge check decides whether the guest sees it.
// Whether it is a new request or a follow-up is decided from the student's SAVED plan on the server, not from the browser's canvas.
async function gated(userId: string, say: string, canvas: Canvas, language: string, extra: Partial<TurnResult> = {}): Promise<TurnResult> {
  const gate = await applyKnowledgeGate({ canvas, userId, language });
  if (gate.blocked && gate.say) return publicTurn(gate.say, gate.canvas, language, { ...extra, knowledgeGap: true });
  return publicTurn(say, canvas, language, extra);
}

export async function runTurn(userId: string, input: TurnInput): Promise<TurnResult> {
  const { language, scene } = input;
  const georgian = language === 'ka';

  // Georgian only: fixed, reviewed copy, no model call, no cost.
  // The install links on a saved canvas come from the knowledge index; make sure it is loaded (the who/free turns never search), or an
  // expired cache would silently swap the verified page for the built-in fallback link.
  if (scene === 'who' || scene === 'free') await getKnowledgeIndex().catch(() => null);
  if (georgian && scene === 'who') return publicTurn(WHO_SCRIPT, input.canvas ?? emptyCanvas(), language, { scripted: true });
  if (georgian && scene === 'free') return publicTurn(FREE_SCRIPT, input.canvas ?? emptyCanvas(), language, { scripted: true });

  const design = scene === 'design';
  // The design scene always starts a fresh course. In Georgian the guest's line is fixed copy; in another
  // language the model writes it (and every other scene) from the presenter's brief.
  const fixedGuestLine = design && georgian ? DESIGN_GUEST_MESSAGE : null;
  const brief: SceneBrief | undefined = scene && !(design && georgian) ? scene : undefined;
  const message = fixedGuestLine ?? input.message;
  const history = design ? [] : input.history;
  const canvas = design ? null : input.canvas;

  // Real excerpts of the knowledge base for the goal (hybrid search: any of the nine languages can find Georgian or English
  // material). Null when nothing relevant is found - the prompt is then exactly what it was without a knowledge base.
  // "Who is Aia" / "free dialogue" never change the course, so they need no excerpts.
  const knowledge = scene === 'who' || scene === 'free' ? null : await retrieveGrounding([canvas?.profile?.goal ?? '', fixedGuestLine ?? (design ? DESIGN_GUEST_MESSAGE : message)].filter(Boolean));

  try {
    const effort = await resolveEffort({ userId, requested: input.tier, message });
    const reply = await withEffort(effort, (deployment) =>
      askMetered(userId, (correction) => architectPrompt({ history, message, canvas, language, scene: brief, correction, knowledge }), checkTurn, 2600, deployment)
    );
    // `guestLine` is only meaningful when a stage button asked for it.
    const guestLine = fixedGuestLine ?? (design ? reply.guestLine : null);
    // "Who is Aia" and "free dialogue" never change the course on stage, whatever the model returns for it.
    const keepCanvas = scene === 'who' || scene === 'free';
    if (keepCanvas) return publicTurn(reply.say, input.canvas ?? emptyCanvas(), language, { guestLine, effort: effort.meta });
    return await gated(userId, reply.say, reply.canvas, language, { guestLine, effort: effort.meta });
  } catch (err) {
    // Only a model failure on the design scene is covered; a daily limit (LimitError) still reaches the browser.
    if (design && err instanceof LanguageTeacherError) {
      return gated(userId, DESIGN_FALLBACK.say, DESIGN_FALLBACK.canvas, 'ka', { guestLine: DESIGN_GUEST_MESSAGE, fallback: true });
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
  language: string;
}

export async function askModule(userId: string, input: ModuleQuestion, tier?: EffortTier): Promise<{ answer: string; effort: EffortMeta }> {
  const check = (parsed: unknown): Checked<{ answer: string }> => {
    const result = moduleReplySchema.safeParse(parsed);
    if (!result.success) return { ok: false, problem: 'it did not match the required JSON shape' };
    const problem = wordingProblem(result.data.answer);
    return problem ? { ok: false, problem } : { ok: true, value: result.data };
  };
  const knowledge = await retrieveGrounding([input.moduleTitle, input.goal ?? '', input.question].filter(Boolean));
  const effort = await resolveEffort({ userId, requested: tier, message: input.question });
  const { answer } = await withEffort(effort, (deployment) =>
    askMetered(userId, (correction) => `${moduleAskPrompt({ ...input, knowledge })}${correction ? `\n\nYour previous answer was rejected: ${correction}. Fix exactly that.` : ''}`, check, 500, deployment)
  );
  return { answer, effort: effort.meta };
}
