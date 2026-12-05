// API client for the universal ecosystem tool access: the caller's state + auto-trial (Backend routes/toolAccess.ts)
// and the admin controls (Backend routes/admin/adminToolAccess.ts). Used by <ToolAccessGate> and the admin pages
// /admin/users/[id] and /admin/ecosystem-tools. The full access decision stays in digitalToolAccessService (Backend).
import apiClient from './apiClient';

export type ToolAccessStatus = 'trial' | 'active' | 'expired' | 'revoked' | 'none';

export interface ToolAccessCheck {
  toolKey: string;
  allowed: boolean;
  status: ToolAccessStatus;
  expiresAt: string | null;
  isUnlimited: boolean;
  daysLeft: number | null;
  trialUsed: boolean;
}

export interface MyToolAccess {
  toolKey: string;
  allowed: boolean;
  source: string;
  accessEndsAt: string | null;
  ecosystem: ToolAccessCheck | null;
  canStartTrial: boolean;
  trialDays: number;
  trialCredits: number;
}

export interface EcosystemToolInfo {
  key: string; name: string; path: string; standaloneHost: string | null;
  autoTrialEnabled: boolean; trialDays: number; trialCredits: number;
  /** Admin-set "how to use" video (https YouTube / Vimeo / Bunny / .mp4), null when none. */
  tutorialVideoUrl: string | null;
}

export async function getEcosystemTools(): Promise<EcosystemToolInfo[]> {
  return (await apiClient.get<{ data: EcosystemToolInfo[] }>('/tool-access/tools')).data.data;
}

// One public fetch per page load, shared by every place that shows the tool's video.
let toolsPromise: Promise<EcosystemToolInfo[]> | null = null;
export function getEcosystemToolsCached(): Promise<EcosystemToolInfo[]> {
  if (!toolsPromise) toolsPromise = getEcosystemTools().catch((err) => { toolsPromise = null; throw err; });
  return toolsPromise;
}

export async function getMyToolAccess(toolKey: string): Promise<MyToolAccess> {
  return (await apiClient.get<{ data: MyToolAccess }>(`/tool-access/${encodeURIComponent(toolKey)}`)).data.data;
}

export async function startToolTrial(toolKey: string): Promise<ToolAccessCheck> {
  return (await apiClient.post<{ data: { ecosystem: ToolAccessCheck } }>(`/tool-access/${encodeURIComponent(toolKey)}/trial`, {})).data.data.ecosystem;
}

// ---- admin ----

export interface ToolAccessSettings {
  toolKey: string; name?: string; path?: string; standaloneHost?: string | null;
  autoTrialEnabled: boolean; defaultTrialDays: number; trialCredits: number; saved: boolean;
  tutorialVideoUrl: string | null;
}

export interface AdminToolAccessRow extends ToolAccessCheck {
  name: string;
  effectiveSource: string;
  grantedByAdminId: string | null;
  trialUsedAt: string | null;
  updatedAt: string | null;
  config: ToolAccessSettings;
}

export interface AdminUserToolAccess {
  user: { id: string; email: string; name: string | null };
  creditBalance: number;
  tools: AdminToolAccessRow[];
}

export type ExtendToolAccessInput = { days: number } | { until: string } | { unlimited: true };

const adminBase = '/admin/tool-access';

export async function getAdminUserToolAccess(userId: string): Promise<AdminUserToolAccess> {
  return (await apiClient.get<{ data: AdminUserToolAccess }>(`${adminBase}/users/${encodeURIComponent(userId)}`)).data.data;
}

export async function extendUserToolAccess(userId: string, toolKey: string, input: ExtendToolAccessInput): Promise<ToolAccessCheck> {
  return (await apiClient.post<{ data: ToolAccessCheck }>(`${adminBase}/users/${encodeURIComponent(userId)}/${encodeURIComponent(toolKey)}/extend`, input)).data.data;
}

export async function revokeUserToolAccess(userId: string, toolKey: string): Promise<ToolAccessCheck> {
  return (await apiClient.post<{ data: ToolAccessCheck }>(`${adminBase}/users/${encodeURIComponent(userId)}/${encodeURIComponent(toolKey)}/revoke`, {})).data.data;
}

export async function grantUserTestCredits(userId: string, credits: number, toolKey?: string): Promise<number> {
  return (await apiClient.post<{ data: { creditBalance: number } }>(`${adminBase}/users/${encodeURIComponent(userId)}/credits`, { credits, ...(toolKey ? { toolKey } : {}) })).data.data.creditBalance;
}

export async function getToolAccessConfigs(): Promise<ToolAccessSettings[]> {
  return (await apiClient.get<{ data: ToolAccessSettings[] }>(`${adminBase}/configs`)).data.data;
}

export async function saveToolAccessConfig(toolKey: string, input: { autoTrialEnabled: boolean; defaultTrialDays: number; trialCredits: number; tutorialVideoUrl: string | null }): Promise<ToolAccessSettings> {
  return (await apiClient.put<{ data: ToolAccessSettings }>(`${adminBase}/configs/${encodeURIComponent(toolKey)}`, input)).data.data;
}

// ---- landing showcase photos (public read; admin writes: Backend routes/admin/adminToolShowcase.ts) ----

export interface ToolShowcaseItem { id: string; imageUrl: string; title: string; description: string }

/** Public: the photos in display order; [] means the landing keeps its built-in pictures. */
export async function getToolShowcase(toolKey: string): Promise<ToolShowcaseItem[]> {
  return (await apiClient.get<{ data: ToolShowcaseItem[] }>(`/tool-access/tools/${encodeURIComponent(toolKey)}/showcase`)).data.data;
}

const showcaseBase = (toolKey: string) => `${adminBase}/configs/${encodeURIComponent(toolKey)}/showcase`;

export async function adminListToolShowcase(toolKey: string): Promise<ToolShowcaseItem[]> {
  return (await apiClient.get<{ data: ToolShowcaseItem[] }>(showcaseBase(toolKey))).data.data;
}

export async function adminAddToolShowcase(toolKey: string, image: File, text: { title: string; description: string }): Promise<ToolShowcaseItem[]> {
  const form = new FormData();
  form.append('image', image);
  form.append('title', text.title);
  form.append('description', text.description);
  return (await apiClient.post<{ data: ToolShowcaseItem[] }>(showcaseBase(toolKey), form)).data.data;
}

export async function adminReplaceToolShowcaseImage(toolKey: string, id: string, image: File): Promise<ToolShowcaseItem[]> {
  const form = new FormData();
  form.append('image', image);
  return (await apiClient.post<{ data: ToolShowcaseItem[] }>(`${showcaseBase(toolKey)}/${encodeURIComponent(id)}/image`, form)).data.data;
}

export async function adminUpdateToolShowcase(toolKey: string, id: string, text: { title: string; description: string }): Promise<ToolShowcaseItem[]> {
  return (await apiClient.patch<{ data: ToolShowcaseItem[] }>(`${showcaseBase(toolKey)}/${encodeURIComponent(id)}`, text)).data.data;
}

export async function adminDeleteToolShowcase(toolKey: string, id: string): Promise<ToolShowcaseItem[]> {
  return (await apiClient.delete<{ data: ToolShowcaseItem[] }>(`${showcaseBase(toolKey)}/${encodeURIComponent(id)}`)).data.data;
}

export async function adminReorderToolShowcase(toolKey: string, ids: string[]): Promise<ToolShowcaseItem[]> {
  return (await apiClient.put<{ data: ToolShowcaseItem[] }>(`${showcaseBase(toolKey)}/order`, { ids })).data.data;
}
