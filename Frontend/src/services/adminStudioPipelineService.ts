// API client for the Studio Pipeline admin page (/admin/studio-pipeline).
// Backend: Backend/src/routes/admin/adminStudioPipeline.ts. Products a job
// creates are approved on /admin/products like any other PENDING product.
import apiClient from './apiClient';
import type { AgentCategoryKey } from './adminProductAgentService';

export type PipelineJobStatus = 'QUEUED' | 'RUNNING' | 'WAITING_APPROVAL' | 'DONE' | 'FAILED' | 'CANCELLED';
export type PipelineStepStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | 'SKIPPED' | 'NOT_ENABLED';

export interface PipelinePlan {
  count: number;
  category: AgentCategoryKey;
  theme: { en: string; ka: string };
  notes: string;
}

export interface PipelineReport {
  total: number;
  created: number;
  failed: number;
  cancelled: number;
  // Money fields are stripped by the API for non-SUPER_ADMIN tiers.
  totalCostUsd?: number;
  stoppedReason?: string;
  products: { index: number; productId: string; adminUrl: string }[];
  failures: { index: number; error: string }[];
}

type StepDetails = { startedAt?: string; finishedAt?: string; error?: string };

export interface PipelineItem {
  id: string;
  index: number;
  category: AgentCategoryKey;
  theme: string;
  status: PipelineJobStatus;
  productId: string | null;
  designStatus: PipelineStepStatus;
  storeStatus: PipelineStepStatus;
  etsyStatus: PipelineStepStatus;
  socialStatus: PipelineStepStatus;
  steps: { design?: StepDetails; store?: StepDetails };
  costUsd?: number;
}

export interface PipelineJob {
  id: string;
  command: string;
  plan: PipelinePlan;
  status: PipelineJobStatus;
  source: 'ADMIN' | 'CLI' | 'SCHEDULE';
  costUsd?: number;
  report: PipelineReport | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  items?: PipelineItem[];
  _count?: { items: number };
}

export interface GatewayTierStats {
  tier: 'main' | 'mini' | 'image';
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
  lastError: { at: string; kind: string; message: string } | null;
}

export async function previewCommand(command: string): Promise<PipelinePlan> {
  const res = await apiClient.post<{ data: { plan: PipelinePlan } }>('/admin/studio-pipeline/preview', { command });
  return res.data.data.plan;
}

// Sends the already-previewed plan, so the run uses exactly what was shown.
export async function createPipelineJob(command: string, plan?: PipelinePlan): Promise<PipelineJob> {
  const res = await apiClient.post<{ data: PipelineJob }>('/admin/studio-pipeline/jobs', plan ? { command, plan } : { command });
  return res.data.data;
}

export async function listPipelineJobs(page = 1): Promise<{ jobs: PipelineJob[]; total: number }> {
  const res = await apiClient.get<{ data: PipelineJob[]; meta: { total: number } }>('/admin/studio-pipeline/jobs', { params: { page, pageSize: 20 } });
  return { jobs: res.data.data, total: res.data.meta.total };
}

export async function getPipelineJob(id: string): Promise<PipelineJob> {
  const res = await apiClient.get<{ data: PipelineJob }>(`/admin/studio-pipeline/jobs/${id}`);
  return res.data.data;
}

export async function cancelPipelineJob(id: string): Promise<void> {
  await apiClient.post(`/admin/studio-pipeline/jobs/${id}/cancel`);
}

export async function getGatewayStats(): Promise<GatewayTierStats[]> {
  const res = await apiClient.get<{ data: GatewayTierStats[] }>('/admin/studio-pipeline/gateway/stats');
  return res.data.data;
}
