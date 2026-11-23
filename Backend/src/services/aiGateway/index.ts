/**
 * Shared Azure AI gateway — every paced call to Azure OpenAI (chat tiers
 * 'main' / 'mini') and gpt-image ('image') goes through here so several
 * agents share one quota without tripping 429s.
 * Exports: gatewayChat, gatewayImage, getGatewayStats, GatewayChatParams,
 * GatewayChatResult, GatewayImageResult, GatewayError, __resetGatewayForTests.
 *
 * Per tier: a rolling 60 s token/request budget (bucket.ts), a priority FIFO
 * queue with a concurrency cap and a tier-wide pause after 429 (lane.ts),
 * and the retry policy below (errors.ts classifies). Deployments and limits:
 * config.ts / utils/env.ts. State is in memory, per server instance.
 *
 * Callers today: productAgent/ai.ts (images + JSON text), marketingPlanner
 * (via writeJson, 'mini'), studioPipeline (command parsing).
 */
import { callAzureChatCompletionFull, AzureChatMessage } from '../ai/azureChatCompletionService';
import { generateImage, GenerateImageParams, GenerateImageResult, ImageErrorClassification } from '../ai/azureImageService';
import { buildGatewayConfig, GATEWAY_TIERS, GatewayConfig, GatewayPriority, GatewayTier } from './config';
import { backoffMs, classifyError, GatewayError, GatewayErrorKind, isRetryableKind, retryAfterFromError } from './errors';
import { TierLane } from './lane';

export { GatewayError } from './errors';
export type { GatewayTier, GatewayPriority } from './config';

export const MAX_ATTEMPTS = 6;
export const MAX_TOTAL_WAIT_MS = 5 * 60_000;
const DEFAULT_OUTPUT_TOKENS = 1_000;
// A rough flat count for an image part in a vision message.
const IMAGE_PART_TOKENS = 1_000;

let config: GatewayConfig = buildGatewayConfig();
let lanes: Record<GatewayTier, TierLane> = makeLanes(config);

function makeLanes(c: GatewayConfig): Record<GatewayTier, TierLane> {
  return { main: new TierLane(c.main), mini: new TierLane(c.mini), image: new TierLane(c.image) };
}

/** Tests only: start from empty lanes with the given config. */
export function __resetGatewayForTests(c: GatewayConfig = buildGatewayConfig()): void {
  config = c;
  lanes = makeLanes(c);
}

export function estimateChatTokens(messages: AzureChatMessage[], maxOutputTokens?: number): number {
  let chars = 0;
  let images = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') chars += m.content.length;
    else
      for (const part of m.content) {
        if (typeof part.text === 'string') chars += part.text.length;
        else images += 1;
      }
  }
  return Math.ceil(chars / 3.5) + images * IMAGE_PART_TOKENS + (maxOutputTokens ?? DEFAULT_OUTPUT_TOKENS);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Shared retry loop. `call` throws on failure; the thrown value is
// classified to decide between retrying and failing fast.
async function runPaced<T>(
  tier: GatewayTier,
  label: string,
  estimatedTokens: number,
  priority: GatewayPriority,
  call: () => Promise<{ value: T; actualTokens?: number }>
): Promise<{ value: T; attempts: number; waitedMs: number }> {
  const lane = lanes[tier];
  let waitedMs = 0;
  for (let attempt = 1; ; attempt++) {
    const ticket = await lane.acquire(estimatedTokens, priority);
    waitedMs += ticket.queuedMs;
    try {
      const { value, actualTokens } = await call();
      ticket.finish(actualTokens);
      return { value, attempts: attempt, waitedMs };
    } catch (err) {
      // A failed call keeps its estimate in the budget: a 429'd request may
      // still have been counted by Azure.
      ticket.finish();
      const kind = classifyError(err);
      const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err);
      const status = (err as { status?: number })?.status;
      lane.recordError(kind, message);
      if (!isRetryableKind(kind)) {
        throw new GatewayError(kind, `[ai-gateway:${tier}] ${label}: ${kind} — ${message}`.slice(0, 600), status, attempt);
      }
      const retryAfter = retryAfterFromError(err) ?? (err as { retryAfterMs?: number })?.retryAfterMs;
      const delay = retryAfter ?? backoffMs(attempt);
      // Stop every caller of this tier until Azure's retry time, not just this one.
      if (kind === 'RATE_LIMIT') lane.pause(delay);
      if (attempt >= MAX_ATTEMPTS || waitedMs + delay > MAX_TOTAL_WAIT_MS) {
        throw new GatewayError(kind, `[ai-gateway:${tier}] ${label}: gave up after ${attempt} attempts (${kind}) — ${message}`.slice(0, 600), status, attempt);
      }
      console.warn(`[ai-gateway:${tier}] ${label}: ${kind} on attempt ${attempt}, retrying in ${delay} ms`);
      await sleep(delay);
      waitedMs += delay;
    }
  }
}

export interface GatewayChatParams {
  tier: 'main' | 'mini';
  messages: AzureChatMessage[];
  jsonMode?: boolean;
  // Structured outputs; see azureChatCompletionService.CallAzureChatOptions.
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  temperature?: number;
  maxOutputTokens?: number;
  priority?: GatewayPriority;
  // Short caller name for logs and stats ("product-agent:writeJson").
  label: string;
}

export interface GatewayChatResult {
  content: string;
  usage?: { promptTokens: number; completionTokens: number };
  deployment: string;
  attempts: number;
  waitedMs: number;
}

export async function gatewayChat(params: GatewayChatParams): Promise<GatewayChatResult> {
  const deployment = config[params.tier].deployment;
  const estimate = estimateChatTokens(params.messages, params.maxOutputTokens);
  const { value, attempts, waitedMs } = await runPaced(params.tier, params.label, estimate, params.priority ?? 'pipeline', async () => {
    const res = await callAzureChatCompletionFull({
      messages: params.messages,
      jsonMode: params.jsonMode,
      jsonSchema: params.jsonSchema,
      temperature: params.temperature,
      maxOutputTokens: params.maxOutputTokens,
      deployment,
      // The gateway retries; one primary(+secondary) round per attempt.
      maxRounds: 1,
    });
    return { value: res, actualTokens: res.usage ? res.usage.promptTokens + res.usage.completionTokens : undefined };
  });
  return { content: value.content, usage: value.usage, deployment, attempts, waitedMs };
}

export type GatewayImageResult = GenerateImageResult & { attempts: number; waitedMs: number };

const IMAGE_KIND: Record<ImageErrorClassification, GatewayErrorKind> = {
  AUTHENTICATION_OR_ACCESS: 'AUTH',
  DEPLOYMENT_OR_ENDPOINT: 'NOT_FOUND',
  QUOTA_OR_RATE_LIMIT: 'RATE_LIMIT',
  REQUEST_SCHEMA: 'INVALID_REQUEST',
  CONTENT_FILTER: 'CONTENT_FILTER',
  AZURE_SERVICE: 'SERVICE',
  NETWORK_OR_TIMEOUT: 'NETWORK',
  // e.g. a 200 with no image data: not retried at gateway level.
  UNKNOWN: 'UNKNOWN',
};

// Thrown inside the retry loop for a failed image attempt; `gatewayKind`
// comes from the image service's own classification (errors.ts reads it).
class ImageAttemptFailed extends Error {
  readonly gatewayKind: GatewayErrorKind;
  readonly status?: number;
  readonly retryAfterMs?: number;
  constructor(readonly result: Extract<GenerateImageResult, { success: false }>) {
    super(result.safeErrorMessage);
    this.status = result.httpStatus;
    this.retryAfterMs = result.retryAfterMs;
    this.gatewayKind = result.httpStatus === 408 ? 'TIMEOUT' : IMAGE_KIND[result.errorClassification];
  }
}

/**
 * gpt-image call through the 'image' tier. Never throws for an Azure
 * failure: returns the last failure result (with attempts) so callers keep
 * their existing error handling. Throws only when the image resource is
 * not configured.
 */
export async function gatewayImage(
  params: GenerateImageParams,
  opts: { priority?: GatewayPriority; label?: string } = {}
): Promise<GatewayImageResult> {
  let lastFailure: Extract<GenerateImageResult, { success: false }> | undefined;
  try {
    const { value, attempts, waitedMs } = await runPaced('image', opts.label ?? 'image', 0, opts.priority ?? 'pipeline', async () => {
      const result = await generateImage(params);
      if (!result.success) {
        lastFailure = result;
        throw new ImageAttemptFailed(result);
      }
      return { value: result };
    });
    return { ...value, attempts, waitedMs };
  } catch (err) {
    if (err instanceof GatewayError && lastFailure) return { ...lastFailure, attempts: err.attempts, waitedMs: 0 };
    throw err;
  }
}

export interface TierStats {
  tier: GatewayTier;
  deployment: string;
  queued: number;
  running: number;
  concurrency: number;
  tokensUsedLastMinute: number;
  tokenBudgetPerMinute: number | null;
  requestsLastMinute: number;
  requestBudgetPerMinute: number | null;
  rateLimitedLastHour: number;
  pausedUntil: string | null;
  lastError: { at: string; kind: GatewayErrorKind; message: string } | null;
}

export function getGatewayStats(): TierStats[] {
  return GATEWAY_TIERS.map((tier) => {
    const lane = lanes[tier];
    const c = config[tier];
    return {
      tier,
      deployment: c.deployment,
      queued: lane.queued,
      running: lane.active,
      concurrency: c.concurrency,
      tokensUsedLastMinute: lane.budget.usedTokens(),
      tokenBudgetPerMinute: Number.isFinite(c.tokensPerMinute) ? c.tokensPerMinute : null,
      requestsLastMinute: lane.budget.usedRequests(),
      requestBudgetPerMinute: Number.isFinite(c.requestsPerMinute) ? c.requestsPerMinute : null,
      rateLimitedLastHour: lane.rateLimitsLastHour(),
      pausedUntil: lane.pausedUntil > Date.now() ? new Date(lane.pausedUntil).toISOString() : null,
      lastError: lane.lastError,
    };
  });
}
