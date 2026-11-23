/**
 * Product agent — the two paid AI calls (gpt-image-2 image, Azure OpenAI
 * text) wrapped with cost accounting.
 * Exports: RunCost, generateArtwork, writeJson, WriteJsonOptions.
 *
 * Both go through the shared AI gateway (services/aiGateway/), which paces
 * them against the Azure quota and retries 429/5xx/timeouts.
 *
 * Every call adds its measured cost to a RunCost, which the runner stores on
 * ProductAgentRun.estimatedCostUsd — the admin page's spend numbers and the
 * monthly budget stop both read from that.
 */
import { z } from 'zod';
import { GenerateImageParams } from '../ai/azureImageService';
import { gatewayChat, gatewayImage, GatewayPriority } from '../aiGateway';
import { ArtworkKind, inspectArtwork, QaFailedError, QaVerdict } from './qa';

// USD per 1M tokens. gpt-image-2's public rate is $30/M image output tokens
// and $5/M text input (2026-11); Azure bills on the same token basis. The
// text rates are for the platform's general chat deployment. Overridable by
// env so a price change needs no deploy.
const IMAGE_OUTPUT_USD_PER_M = Number(process.env.PRODUCT_AGENT_IMAGE_OUT_USD_PER_M) || 30;
const IMAGE_INPUT_USD_PER_M = 5;
const TEXT_INPUT_USD_PER_M = Number(process.env.PRODUCT_AGENT_TEXT_IN_USD_PER_M) || 2.5;
const TEXT_OUTPUT_USD_PER_M = Number(process.env.PRODUCT_AGENT_TEXT_OUT_USD_PER_M) || 10;
// gpt-4o-mini (the gateway's 'mini' tier) public rates, 2026-11.
const MINI_INPUT_USD_PER_M = Number(process.env.PRODUCT_AGENT_MINI_IN_USD_PER_M) || 0.15;
const MINI_OUTPUT_USD_PER_M = Number(process.env.PRODUCT_AGENT_MINI_OUT_USD_PER_M) || 0.6;
// When Azure omits usage, assume a high-quality 2048x3072 image's typical
// token count (measured 2026-11-13: 12,736 output tokens).
const FALLBACK_IMAGE_OUTPUT_TOKENS = 13_000;

export class RunCost {
  usd = 0;
  images = 0;
  // Every vision-QA verdict of this run (studio pipeline shows them per item).
  qa: QaVerdict[] = [];
  addImage(usage?: { inputTokens: number; outputTokens: number }): void {
    this.images += 1;
    const out = usage?.outputTokens ?? FALLBACK_IMAGE_OUTPUT_TOKENS;
    this.usd += (out * IMAGE_OUTPUT_USD_PER_M + (usage?.inputTokens ?? 100) * IMAGE_INPUT_USD_PER_M) / 1_000_000;
  }
  addText(usage?: { promptTokens: number; completionTokens: number }, tier: 'main' | 'mini' = 'main'): void {
    if (!usage) {
      this.usd += tier === 'mini' ? 0.001 : 0.01;
      return;
    }
    const [inRate, outRate] = tier === 'mini' ? [MINI_INPUT_USD_PER_M, MINI_OUTPUT_USD_PER_M] : [TEXT_INPUT_USD_PER_M, TEXT_OUTPUT_USD_PER_M];
    this.usd += (usage.promptTokens * inRate + usage.completionTokens * outRate) / 1_000_000;
  }
}

// Wording added to every artwork prompt: the agent must never imitate a
// named artist, brand or character, and the generated picture must not
// carry text (Georgian letters in particular come out garbled — all text in
// products is typeset by our own PDF renderer instead).
const ART_GUARDRAILS =
  'Original artwork. Do not imitate any specific named artist, brand, logo, trademark or copyrighted character. ' +
  'No text, letters, numbers, signature or watermark anywhere in the image. No frame, no mat, no wall — only the flat artwork filling the whole canvas.';

async function generateOnce(cost: RunCost, prompt: string, size: GenerateImageParams['size'], quality: 'high' | 'medium'): Promise<Buffer> {
  // The gateway retries transient failures (honouring Retry-After) and
  // fails fast on content-filter / schema errors, which would only fail the
  // same way again and cost money.
  const result = await gatewayImage({ prompt, size, quality, outputFormat: 'png' }, { label: 'product-agent:image' });
  if (result.success) {
    cost.addImage(result.usage);
    return result.buffer;
  }
  throw new Error(`Image generation failed (${result.errorClassification}): ${result.safeErrorMessage.slice(0, 300)}`);
}

// Generates a picture and, when `qa` is given, has the vision model inspect
// it (qa.ts); a failed inspection triggers ONE regeneration that is told
// what was wrong. The second picture is used either way — a product is
// still reviewed by the admin before it is published.
export async function generateArtwork(
  cost: RunCost,
  // strictQa: a second failed inspection throws QaFailedError instead of
  // using the picture anyway (formats that must not ship with defects).
  params: { prompt: string; size: GenerateImageParams['size']; quality: 'high' | 'medium'; guardrails?: boolean; qa?: ArtworkKind; strictQa?: boolean }
): Promise<Buffer> {
  const prompt = params.guardrails === false ? params.prompt : `${params.prompt}

${ART_GUARDRAILS}`;
  const first = await generateOnce(cost, prompt, params.size, params.quality);
  if (!params.qa) return first;
  const verdict = await inspectArtwork(cost, first, params.qa);
  cost.qa.push({ kind: params.qa, attempt: 1, ok: verdict.ok, problems: verdict.problems, at: new Date().toISOString() });
  if (verdict.ok) return first;
  console.log(`[product-agent] image rejected by QA (${params.qa}): ${verdict.problems.join('; ')} — regenerating once`);
  const second = await generateOnce(cost, `${prompt}

A previous attempt had these problems, avoid them: ${verdict.problems.join('; ')}.`, params.size, params.quality);
  if (!params.strictQa) return second;
  const again = await inspectArtwork(cost, second, params.qa);
  cost.qa.push({ kind: params.qa, attempt: 2, ok: again.ok, problems: again.problems, at: new Date().toISOString() });
  if (!again.ok) throw new QaFailedError(params.qa, again.problems);
  return second;
}

export interface WriteJsonOptions {
  // Gateway tier: 'main' (default, the full model) or 'mini' (cheaper).
  tier?: 'main' | 'mini';
  priority?: GatewayPriority;
  label?: string;
}

// One JSON-mode chat call validated against a Zod schema; on a schema
// mismatch the model gets one chance to fix its own output.
export async function writeJson<T>(cost: RunCost, system: string, user: string, schema: z.ZodType<T>, opts: WriteJsonOptions = {}): Promise<T> {
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await gatewayChat({
      tier: opts.tier ?? 'main',
      messages,
      jsonMode: true,
      temperature: 0.9,
      maxOutputTokens: 6000,
      priority: opts.priority,
      label: opts.label ?? 'product-agent:writeJson',
    });
    cost.addText(res.usage, opts.tier ?? 'main');
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.content);
    } catch {
      parsed = undefined;
    }
    const check = schema.safeParse(parsed);
    if (check.success) return check.data;
    if (attempt === 2) throw new Error(`AI returned invalid JSON: ${check.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    messages.push({ role: 'assistant', content: res.content });
    messages.push({
      role: 'user',
      content: `That JSON does not match the required shape: ${check.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}. Return the corrected full JSON only.`,
    });
  }
  throw new Error('unreachable');
}
