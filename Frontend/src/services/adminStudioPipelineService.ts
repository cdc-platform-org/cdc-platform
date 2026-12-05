// API client for the Studio Pipeline admin page (/admin/studio-pipeline).
// Backend: Backend/src/routes/admin/adminStudioPipeline.ts. Products a job
// creates are approved on /admin/products like any other PENDING product.
import apiClient from './apiClient';
import type { AgentCategoryKey } from './adminProductAgentService';

// QA_FAILED: item only — its pictures failed the vision QA gate twice, nothing was published.
export type PipelineJobStatus = 'QUEUED' | 'RUNNING' | 'WAITING_APPROVAL' | 'DONE' | 'FAILED' | 'CANCELLED' | 'QA_FAILED';
export type PipelineStepStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | 'SKIPPED' | 'NOT_ENABLED' | 'PENDING_APPROVAL' | 'SCHEDULED';

export interface PipelinePlan {
  count: number;
  category: AgentCategoryKey;
  theme: { en: string; ka: string };
  notes: string;
  // Coloring books only.
  pageCount?: number;
}

// What a plan will take before it runs (Backend studioPipeline/estimate.ts).
// usd is stripped by the API for non-SUPER_ADMIN tiers.
export interface PlanEstimate {
  images: number;
  minutes: number;
  usd?: number;
}

export interface QaVerdict {
  kind: string;
  attempt: number;
  ok: boolean;
  problems: string[];
  at: string;
}

export interface PipelineReport {
  total: number;
  created: number;
  failed: number;
  qaFailed?: number;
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
  // Social step (Backend services/social/): the planner posts made for this product.
  socialPosts?: Array<{ id: string; platform: 'FACEBOOK' | 'INSTAGRAM'; mediaType: string; status: string; publishStatus: string | null; scheduledAt: string; permalink: string | null; publishError: string | null; caption: string; videoUrl: string | null }>;
  // Preview video (Backend productAgent/video/), rendered after the store step.
  videoStatus?: PipelineStepStatus;
  videoSquareUrl?: string | null;
  videoPortraitUrl?: string | null;
  videoError?: string | null;
  steps: { design?: StepDetails; store?: StepDetails; qa?: QaVerdict[]; etsy?: { listingId?: string | null; editUrl?: string; error?: string; warnings?: string[]; at?: string } };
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

export async function previewCommand(command: string): Promise<{ plan: PipelinePlan; estimate?: PlanEstimate }> {
  const res = await apiClient.post<{ data: { plan: PipelinePlan; estimate?: PlanEstimate } }>('/admin/studio-pipeline/preview', { command });
  return { plan: res.data.data.plan, estimate: res.data.data.estimate };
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

// ---- Daily trend brief (Backend/src/services/trendIntel/) -----------------

export type TrendSource = "store" | "etsy" | "pinterest" | "calendar" | "model";

export interface DailyTrend {
  rank: number;
  name: string;
  styleName: string;
  category: AgentCategoryKey;
  themeEn: string;
  themeKa: string;
  keywords: string[];
  formats: string[];
  priceUsd: { min: number; max: number };
  priceGel: { min: number; max: number };
  bestsellerStructure: string;
  tags: string[];
  sources: TrendSource[];
  confidence: "high" | "medium" | "low";
  why: string;
}

export interface DailyBrief {
  summary: string;
  trends: DailyTrend[];
  styles: { name: string; description: string }[];
  priceRanges: {
    format: string;
    usd?: { min: number; max: number };
    gel?: { min: number; max: number };
    note?: string;
  }[];
  // Partial brief: some model output was dropped or fewer than 10 trends.
  degraded?: boolean;
  droppedTrends?: number;
  issues?: string[];
}

export interface TrendsToday {
  today: {
    day: string;
    // DEGRADED: the model answer had no usable trends (source data kept).
    status: "RUNNING" | "READY" | "DEGRADED" | "FAILED";
    error: string | null;
    summary?: string | null;
    sources: Record<string, unknown>;
    updatedAt: string;
  } | null;
  latest: {
    day: string;
    brief: DailyBrief;
    sources: Record<string, unknown>;
    updatedAt: string;
  } | null;
  sourcesConfigured: Record<
    "store" | "etsy" | "pinterest" | "calendar",
    boolean
  >;
}

export async function getTrendsToday(): Promise<TrendsToday> {
  const res = await apiClient.get<{ data: TrendsToday }>(
    "/admin/studio-pipeline/trends/today",
  );
  return res.data.data;
}

export async function refreshTrendsNow(): Promise<void> {
  await apiClient.post("/admin/studio-pipeline/trends/refresh");
}

// ---- Etsy shop connection + draft publisher (Backend services/etsy/) ------

export interface EtsyStatus {
  connected: boolean;
  shopId?: string;
  shopName?: string | null;
  expiresAt?: string;
  autoPublishOnApprove?: boolean;
  alwaysUsePortal?: boolean;
  // Exact URL to register in the Etsy app (Callback URLs).
  redirectUri: string;
  apiKeyConfigured: boolean;
}

export async function getEtsyStatus(): Promise<EtsyStatus> {
  const res = await apiClient.get<{ data: EtsyStatus }>('/admin/studio-pipeline/etsy/status');
  return res.data.data;
}

/** Returns the etsy.com authorize URL; the caller navigates the browser there. */
export async function startEtsyConnect(): Promise<string> {
  const res = await apiClient.post<{ data: { url: string } }>('/admin/studio-pipeline/etsy/connect');
  return res.data.data.url;
}

export async function disconnectEtsy(): Promise<void> {
  await apiClient.post('/admin/studio-pipeline/etsy/disconnect');
}

export async function setEtsyAutoPublish(autoPublishOnApprove: boolean): Promise<EtsyStatus> {
  const res = await apiClient.put<{ data: EtsyStatus }>('/admin/studio-pipeline/etsy/settings', { autoPublishOnApprove });
  return res.data.data;
}

/** rebuildEnAssets: first (re)build the English-only Etsy assets ("Etsy draft-ის განახლება"). */
export async function publishToEtsy(productId: string, rebuildEnAssets = false): Promise<void> {
  await apiClient.post('/admin/studio-pipeline/etsy/publish', { productId, rebuildEnAssets });
}

export interface StudioPortal {
  pageId: string;
  url: string | null;
  requireOrderUnlock: boolean;
  isActive: boolean;
}

export async function getStudioPortal(productId: string): Promise<StudioPortal | null> {
  const res = await apiClient.get<{ data: StudioPortal | null }>(`/admin/studio-pipeline/etsy/portal/${productId}`);
  return res.data.data;
}

export async function regenerateStudioPortal(pageId: string): Promise<string> {
  const res = await apiClient.post<{ data: { url: string } }>(`/admin/studio-pipeline/etsy/portal/${pageId}/regenerate`);
  return res.data.data.url;
}

export async function setPortalUnlock(pageId: string, requireOrderUnlock: boolean): Promise<void> {
  await apiClient.put(`/admin/studio-pipeline/etsy/portal/${pageId}`, { requireOrderUnlock });
}

export async function setEtsyAlwaysPortal(alwaysUsePortal: boolean): Promise<EtsyStatus> {
  const res = await apiClient.put<{ data: EtsyStatus }>('/admin/studio-pipeline/etsy/settings', { alwaysUsePortal });
  return res.data.data;
}

// ---- Etsy listings audit + access-PDF backfill (Backend services/etsy/listingsAudit.ts)

export interface AttachPlan {
  action: 'none' | 'add' | 'needs-removal' | 'needs-product';
  reason: string;
  keep: number[];
  removable: Array<{ id: number; name: string }>;
}

export interface EtsyAuditRow {
  listingId: string;
  title: string;
  state: string;
  url: string | null;
  link: 'pipeline' | 'manual' | 'unmatched';
  product: { id: string; title: string; createdByAgent: boolean } | null;
  suggestedProductId: string | null;
  files: Array<{ id: number; name: string; bytes: number | null; rank: number | null }>;
  hasAccessPdf: boolean;
  portal: { status: 'ok' | 'missing' | 'inactive' | 'mismatch' | 'no-files' | 'n/a'; url: string | null };
  plan: AttachPlan;
}

export interface AttachResult {
  applied: boolean;
  listingId: string;
  state: string;
  productId: string;
  plan: AttachPlan;
  removeFileId: number | null;
  portalUrl: string | null;
  uploaded: string | null;
}

/** Read-only audit of the shop's active + draft listings. */
export async function getEtsyListingsAudit(): Promise<{ rows: EtsyAuditRow[]; products: Array<{ id: string; title: string }> }> {
  const res = await apiClient.get<{ data: { rows: EtsyAuditRow[]; products: Array<{ id: string; title: string }> } }>('/admin/studio-pipeline/etsy/listings-audit');
  return res.data.data;
}

/** Dry-run unless apply is true. */
export async function attachEtsyAccessPdf(listingId: string, body: { productId?: string; apply?: boolean; removeFileId?: number; confirmActive?: boolean }): Promise<AttachResult> {
  const res = await apiClient.post<{ data: AttachResult }>(`/admin/studio-pipeline/etsy/listings/${listingId}/access-pdf`, body);
  return res.data.data;
}

// ---- Trend -> pipeline command (Backend studioPipeline/compose.ts) --------

export interface ComposedCommand {
  command: string;
  notes: string[];
  estimatedCost?: PlanEstimate;
  count: number;
  pageCount: number | null;
  source: 'ai' | 'template';
}

/** Composes a Georgian command for one trend of the latest brief. Nothing runs. */
export async function composeTrendCommand(rank: number, count: number): Promise<ComposedCommand> {
  const res = await apiClient.post<{ data: ComposedCommand }>('/admin/studio-pipeline/trends/compose-command', { rank, count });
  return res.data.data;
}
