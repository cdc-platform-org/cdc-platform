/**
 * Admin client of the ready-made course agent: Backend routes/admin/adminReadyCourses.ts (/api/admin/ready-courses).
 * The knowledge-version review (Before / After, publish / reject of an update) stays in courseAgentService (/api/admin/course-agent).
 */
import axios from 'axios';
import apiClient from './apiClient';

export type CourseKind = 'AI_READY_MADE' | 'LIVE';
export type BillingType = 'ONE_TIME' | 'MONTHLY';
export const DEFAULT_READY_COURSE_PRICE_GEL = 99;

export interface AdminKindCourse {
  id: string;
  title: string;
  category: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  originalPrice: number;
  billingType: BillingType;
  deliveryMode: 'LIVE_WORKSHOP' | 'AI_AGENT_COURSE';
  createdAt: string;
  enrolledCount: number;
  moduleCount: number;
  agentBuilt: boolean;
  hasAiTeacher: boolean;
  buildStatus: 'BUILDING' | 'READY' | 'FAILED' | null;
  buildError: string | null;
  buildProgress: { step?: string; done?: number; total?: number } | null;
  syncedAt: string | null;
  knowledgeVersion: number | null;
  openUpdateVersionId: string | null;
}

export interface KnowledgeSources {
  folders: { id: string; nameKa: string; nameEn: string; parentId: string | null; verifiedCount: number }[];
  // verified = published AND public (only those can be picked).
  documents: { key: string; title: string; folderId: string | null; status: string; visibility: string; verified: boolean; updatedAt: string }[];
}

export interface CreateReadyCourseBody {
  title: string;
  topic: string;
  category?: string;
  audience?: string;
  folderIds: string[];
  sourceKeys: string[];
  priceGel: number;
  billingType: BillingType;
  lessonCount: number;
  teachingLocale?: string;
  /** Languages the course is taught in (ka, en); the first is the one the agent builds in, the other is translated. */
  teachingLocales: string[];
}

export interface UpdatePreview {
  changed: { key: string; title: string }[];
  added: { key: string; title: string; modulePosition: number | null }[];
  removed: { key: string; title: string }[];
  outdatedModules: { position: number; title: string; reasons: string[] }[];
  upToDate: boolean;
  openDraftVersionId: string | null;
}

const base = '/admin/ready-courses';

/** The server's message (and code) of a failed call, for the admin's eyes. */
export function apiError(err: unknown, fallback: string): { message: string; code?: string } {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { message?: string; code?: string } | undefined;
    return { message: data?.message || fallback, code: data?.code };
  }
  return { message: fallback };
}

export const listCoursesByKind = async (kind: CourseKind) => (await apiClient.get<{ data: AdminKindCourse[] }>(base, { params: { kind } })).data.data;
export const getKnowledgeSources = async () => (await apiClient.get<{ data: KnowledgeSources }>(`${base}/sources`)).data.data;
export const createReadyCourse = async (body: CreateReadyCourseBody) => (await apiClient.post<{ data: { courseId: string } }>(base, body)).data.data;
export const rebuildReadyCourse = async (courseId: string) => { await apiClient.post(`${base}/${courseId}/build`); };
export const publishReadyCourse = async (courseId: string) => { await apiClient.post(`${base}/${courseId}/publish`); };
/** Makes the missing English card/hero images from the Georgian ones (paid image calls). */
export const localizeReadyCourseImages = async (courseId: string) =>
  (await apiClient.post<{ data: { thumbnailUrlEn: string | null; coverImageUrlEn: string | null; made: number } }>(`${base}/${courseId}/localize-images`)).data.data;
export const unpublishReadyCourse = async (courseId: string) => { await apiClient.post(`${base}/${courseId}/unpublish`); };
export const updateReadyCourseSettings = async (courseId: string, patch: { priceGel?: number; billingType?: BillingType }) => { await apiClient.patch(`${base}/${courseId}/settings`, patch); };
export const setCourseDeliveryMode = async (courseId: string, deliveryMode: 'LIVE_WORKSHOP' | 'AI_AGENT_COURSE') => { await apiClient.patch(`${base}/${courseId}/delivery-mode`, { deliveryMode }); };
export const getUpdatePreview = async (courseId: string) => (await apiClient.get<{ data: UpdatePreview }>(`${base}/${courseId}/update-preview`)).data.data;
export const createUpdateDraft = async (courseId: string) => (await apiClient.post<{ data: { versionId: string; preview: UpdatePreview } }>(`${base}/${courseId}/update`)).data.data;

/** Lessons of an agent-built course still at the old fixed 35:00 and the length each would get (VIDEO = its real AI video). */
export interface DurationRecompute {
  candidates: number;
  changes: { lessonId: string; title: string; fromSeconds: number; toSeconds: number; source: 'VIDEO' | 'ESTIMATE' }[];
  skipped: number;
  applied: boolean;
}
/** dryRun = only the preview (the server's default); false writes it. A length set by hand since the preview is never overwritten. */
export const recomputeLessonDurations = async (courseId: string, dryRun: boolean) =>
  (await apiClient.post<{ data: DurationRecompute }>(`${base}/${courseId}/recompute-durations`, { dryRun })).data.data;
