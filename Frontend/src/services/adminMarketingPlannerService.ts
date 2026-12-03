// API client for the AI marketing planner (/admin/marketing-planner).
// Backend: Backend/src/routes/admin/adminMarketingPlanner.ts.
import apiClient from './apiClient';

export type PlannerPlatform = 'FACEBOOK' | 'INSTAGRAM' | 'PINTEREST';
export type PlannerMediaType = 'IMAGE' | 'CAROUSEL' | 'REEL' | 'VIDEO' | 'STORY' | 'PIN';

// One rendered brand-kit asset (Backend services/brandKit/product.ts MediaItem).
export interface PlannerMediaItem {
  type: 'image' | 'video';
  url: string;
  width: number;
  height: number;
  durationSeconds?: number;
}
export type PlannerPostStatus = 'DRAFT' | 'APPROVED' | 'REJECTED' | 'PUBLISHED';

export interface PlannerSettings {
  enabled: boolean;
  facebookPerWeek: number;
  instagramPerWeek: number;
  postHourTbilisi: number;
  brandNotes: string;
}

export interface PlannerPost {
  id: string;
  platform: PlannerPlatform;
  status: PlannerPostStatus;
  productId: string | null;
  product: { id: string; title: string } | null;
  weekStart: string;
  scheduledAt: string;
  angle: string;
  caption: string;
  originalCaption: string | null;
  hashtags: string[];
  productUrl: string;
  imageUrl: string | null;
  rejectionReason: string | null;
  publishedAt: string | null;
  costUsd: number;
  // caption + link (FB) / "link in bio" (IG) + hashtags — what gets pasted into Meta.
  fullText: string;
  // Auto-publishing (Backend services/social/).
  // CMO = mirrored Autonomous CMO task (Backend services/cmo/campaigns.ts).
  source?: 'PLANNER' | 'PIPELINE' | 'CMO';
  mediaType?: PlannerMediaType;
  mediaUrls?: string[];
  videoUrl?: string | null;
  // META_SCHEDULED = Facebook post scheduled natively in Meta (visible in Business Suite Planner).
  publishStatus?: 'SCHEDULED' | 'META_SCHEDULED' | 'PUBLISHING' | 'PUBLISHED' | 'FAILED' | null;
  externalPostId?: string | null;
  publishAttempts?: number;
  publishError?: string | null;
  permalink?: string | null;
  // Formats + brand kit (Backend services/social/formatDrafts.ts).
  locale?: 'ka' | 'en';
  hookText?: string | null;
  mediaItems?: PlannerMediaItem[] | null;
  visualsStatus?: 'PENDING' | 'READY' | 'FAILED' | null;
  visualsError?: string | null;
  // CMO campaign this post belongs to (approve the whole campaign at once).
  campaignId?: string | null;
  // Set by approve when the calendar mirror could not be written.
  warning?: string;
}

export interface SocialStatus {
  facebook: boolean;
  instagram: boolean;
  missing: string[];
  calendar: boolean;
  calendarShareWith: string | null;
}

export interface MetaConnection {
  page?: { id: string; name: string };
  instagram?: { id: string; username: string };
  tokenExpiresAt?: string | null;
  errors: string[];
}

export async function getSocialStatus(): Promise<SocialStatus> {
  const { data } = await apiClient.get(`${BASE}/social/status`);
  return data.data;
}

export async function testSocialConnection(): Promise<MetaConnection> {
  const { data } = await apiClient.post(`${BASE}/social/test`);
  return data.data;
}

export interface PlannerOverview {
  week: string;
  settings: PlannerSettings;
  status: { busy: boolean; lastError: string | null; lastFinishedAt: string | null; lastCostUsd: number; configured: boolean };
  posts: PlannerPost[];
}

const BASE = '/admin/marketing-planner';

export async function getPlannerOverview(week?: string): Promise<PlannerOverview> {
  const { data } = await apiClient.get(`${BASE}/overview`, { params: week ? { week } : {} });
  return data.data;
}

export async function savePlannerSettings(s: PlannerSettings): Promise<PlannerSettings> {
  const { data } = await apiClient.put(`${BASE}/settings`, s);
  return data.data;
}

export async function startPlanning(week: string, replaceDrafts: boolean): Promise<void> {
  await apiClient.post(`${BASE}/plan`, { week, replaceDrafts });
}

export type AddPostPlatform = 'facebook' | 'instagram' | 'both';

/** "+ post" buttons: adds one draft (or an FB + IG pair) to the week; nothing is replaced. Runs in the background (202). */
export async function generatePlannerPost(week: string, platform: AddPostPlatform): Promise<void> {
  await apiClient.post(`${BASE}/posts/generate`, { week, platform, mode: 'append' });
}

export async function editPlannerPost(id: string, patch: { caption?: string; hashtags?: string[]; scheduledAt?: string }): Promise<PlannerPost> {
  const { data } = await apiClient.patch(`${BASE}/posts/${id}`, patch);
  return data.data;
}

export async function rewritePlannerPost(id: string, feedback?: string): Promise<PlannerPost> {
  const { data } = await apiClient.post(`${BASE}/posts/${id}/rewrite`, { feedback });
  return data.data;
}

/** Approved auto-published post: out at the next scheduler tick (within 5 minutes). */
export async function publishPlannerPostNow(id: string): Promise<PlannerPost> {
  const { data } = await apiClient.post(`${BASE}/posts/${id}/publish-now`);
  return data.data;
}

/** A post marked published by hand that never reached Meta goes back to the approved queue. */
export async function requeuePlannerPost(id: string): Promise<PlannerPost> {
  const { data } = await apiClient.post(`${BASE}/posts/${id}/requeue`);
  return data.warning ? { ...data.data, warning: data.warning } : data.data;
}

export async function movePlannerPost(id: string, action: 'approve' | 'reject' | 'published' | 'unapprove', reason?: string): Promise<PlannerPost> {
  const { data } = await apiClient.post(`${BASE}/posts/${id}/${action}`, reason ? { reason } : {});
  return data.warning ? { ...data.data, warning: data.warning } : data.data;
}

export async function regeneratePostVisuals(id: string): Promise<PlannerPost> {
  const { data } = await apiClient.post(`${BASE}/posts/${id}/regenerate-visuals`);
  return data.data;
}

/** Approves every draft post of an Autonomous CMO campaign (Backend routes/admin/adminCmo.ts). */
export async function approveCmoCampaign(campaignId: string): Promise<{ approved: number; skipped: string[] }> {
  const { data } = await apiClient.post(`/admin/cmo/campaigns/${campaignId}/approve`);
  return data;
}

export async function deletePlannerPost(id: string): Promise<void> {
  await apiClient.delete(`${BASE}/posts/${id}`);
}
