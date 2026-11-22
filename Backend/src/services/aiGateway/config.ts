/**
 * AI gateway — tier configuration (deployment names and per-minute budgets).
 * Exports: GatewayTier, GATEWAY_TIERS, GatewayPriority, PRIORITY_RANK, TierConfig,
 * GatewayConfig, BUDGET_SHARE, buildGatewayConfig.
 *
 * Values come from utils/env.ts; tests pass their own overrides. The working
 * budget is 85% of the configured Azure quota so a burst that our estimate
 * under-counts still stays below the real limit.
 */
import {
  AZURE_IMAGE_DEPLOYMENT,
  AZURE_IMAGE_RPM,
  AZURE_OPENAI_DEPLOYMENT_NAME,
  AZURE_OPENAI_MAIN_DEPLOYMENT,
  AZURE_OPENAI_MINI_DEPLOYMENT,
  AZURE_RPM_MAIN,
  AZURE_RPM_MINI,
  AZURE_TPM_MAIN,
  AZURE_TPM_MINI,
} from '../../utils/env';

export type GatewayTier = 'main' | 'mini' | 'image';
export const GATEWAY_TIERS: GatewayTier[] = ['main', 'mini', 'image'];

// Lower rank is served first. Within a rank the queue is FIFO.
export type GatewayPriority = 'interactive' | 'pipeline' | 'background';
export const PRIORITY_RANK: Record<GatewayPriority, number> = { interactive: 0, pipeline: 1, background: 2 };

export interface TierConfig {
  deployment: string;
  // Working budgets (already 85% of the quota). Infinity = no cap.
  tokensPerMinute: number;
  requestsPerMinute: number;
  concurrency: number;
}

export type GatewayConfig = Record<GatewayTier, TierConfig>;

export const BUDGET_SHARE = 0.85;

export interface GatewayConfigInput {
  defaultDeployment?: string;
  mainDeployment?: string;
  miniDeployment?: string;
  imageDeployment?: string;
  tpmMain?: number;
  tpmMini?: number;
  rpmMain?: number;
  rpmMini?: number;
  imageRpm?: number;
}

const working = (v: number | undefined): number => (v && v > 0 ? Math.max(1, Math.floor(v * BUDGET_SHARE)) : Infinity);

export function buildGatewayConfig(input: GatewayConfigInput = {}): GatewayConfig {
  const fallback = input.defaultDeployment ?? AZURE_OPENAI_DEPLOYMENT_NAME;
  return {
    main: {
      deployment: (input.mainDeployment ?? AZURE_OPENAI_MAIN_DEPLOYMENT) || fallback,
      tokensPerMinute: working(input.tpmMain ?? AZURE_TPM_MAIN),
      requestsPerMinute: working(input.rpmMain ?? AZURE_RPM_MAIN),
      concurrency: 2,
    },
    mini: {
      deployment: (input.miniDeployment ?? AZURE_OPENAI_MINI_DEPLOYMENT) || fallback,
      tokensPerMinute: working(input.tpmMini ?? AZURE_TPM_MINI),
      requestsPerMinute: working(input.rpmMini ?? AZURE_RPM_MINI),
      concurrency: 4,
    },
    image: {
      deployment: input.imageDeployment ?? AZURE_IMAGE_DEPLOYMENT,
      // gpt-image is limited per request, not per token.
      tokensPerMinute: Infinity,
      requestsPerMinute: working(input.imageRpm ?? AZURE_IMAGE_RPM),
      concurrency: 1,
    },
  };
}
